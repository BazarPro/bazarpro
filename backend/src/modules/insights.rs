//! Figures of a bazaar for its team: the overview (#431), the takings per cashier (#441)
//! and the comparison with an earlier bazaar (#448). Only sums, no lists of items; each view
//! is one answer. What was undone is no longer in `purchases` and so in no figure.

use chrono::{DateTime, Utc};
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};
use serde_with::skip_serializing_none;
use uuid::Uuid;

use super::access::is_platform_admin;
use super::docs::{self, TAKEN_SQL};
use super::donations::RELEASED;
use super::event_roles::{
    Permission, load_vendors_with_calculations, permissions, require_permission, require_team,
};
use super::event_seller::sellers_without_items;
use super::features::FeeGroupAssignment;
use super::labels::sellers_without_printer;
use super::volunteers::{self, Slot};
use crate::error::{AppError, AppResult};
use crate::realtime::Topic;
use crate::register;
use crate::rpc::{Ctx, Registry};
use crate::shape::{Id, ms, ms_opt};

pub fn register(registry: &mut Registry) {
    register!(registry, Query "insights.getOverview" => get_overview);
    register!(registry, Query "insights.getCashiers" => get_cashiers);
    register!(registry, Query "insights.getTimeline" => get_timeline);
    register!(registry, Query "insights.getEarlierEvents" => get_earlier_events);
    register!(registry, Query "insights.compare" => compare);
}

/// More earlier bazaars than anyone looks through
const MAX_EARLIER_EVENTS: i64 = 50;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct EventArgs {
    event_id: Id,
}

/// What was sold. A purchase is what one buyer took home (desk_sales), however many items.
#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
struct SalesTotals {
    /// What the buyers paid
    revenue: Decimal,
    items: i64,
    purchases: i64,
    /// Items from before purchases were recorded: which were bought together is not known
    unassigned_items: i64,
}

/// All sales of the event, or those until a time. An offline sale counts from when the
/// buyer paid (purchases.created_at), however late it was booked.
async fn sales_totals(
    ctx: &mut Ctx,
    event: Uuid,
    until: Option<DateTime<Utc>>,
) -> AppResult<SalesTotals> {
    Ok(sql_as!(
        fetch_one,
        ctx.conn(),
        "SELECT COALESCE(sum(total_amount), 0) AS revenue, count(*) AS items,
                count(DISTINCT desk_sale_id) AS purchases,
                count(*) FILTER (WHERE desk_sale_id IS NULL) AS unassigned_items
         FROM purchases WHERE event_id = $1 AND ($2::timestamptz IS NULL OR created_at <= $2)",
        event,
        until
    ))
}

/// Items of offline sales that could not be booked: their money is in no figure yet.
async fn open_conflicts(ctx: &mut Ctx, event: Uuid) -> AppResult<i64> {
    Ok(sql_scalar!(
        fetch_one,
        ctx.conn(),
        "SELECT count(*) FROM sale_conflicts WHERE event_id = $1 AND resolved_at IS NULL",
        event
    ))
}

/// Items by state, as the tabs of the item list count them
#[derive(Serialize, sqlx::FromRow)]
struct ItemCounts {
    total: i64,
    announced: i64,
    available: i64,
    /// Of the available ones those that stay as a donation instead of going back (#423)
    released: i64,
    sold: i64,
    returned: i64,
    donated: i64,
}

#[skip_serializing_none]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Overview {
    /// The promotion was worked on
    promoted: bool,
    /// Who sells, helpers with items of their own included (`VendorWithCalculations::sells`)
    sellers: usize,
    /// Who helps, by appointment or by shift
    helpers: usize,
    /// Only with a seller limit
    places_taken: Option<i64>,
    places: Option<i32>,
    items: ItemCounts,
    /// Sellers with money to settle, and of them those settled (#330)
    to_settle: usize,
    settled: usize,
    /// Of those still open: paid by bank transfer, so not at the table
    to_transfer: usize,
    purchases: i64,
    items_sold: i64,
    unassigned_items: i64,
    /// What the buyers paid; missing without the right to the cash summary
    revenue: Option<Decimal>,
    open_conflicts: i64,
    /// Sellers who have not entered a single item yet
    sellers_without_items: usize,
    /// Sellers without a printer whose labels the team still has to print
    labels_to_print: usize,
    /// Applications nobody has answered
    applications: i64,
    /// Shifts and supply lists still to come with places left, those that miss most first
    missing_helpers: Vec<MissingHelpers>,
    /// Who promised to help and waits for the team's yes, for shifts still to come
    helpers_to_confirm: i64,
    /// Begun shifts without a word on whether they were there; only where it lowers the fees
    helpers_to_check: i64,
}

#[derive(Serialize)]
struct MissingHelpers {
    title: String,
    missing: i64,
    supplies: bool,
}

/// What the volunteer plan still needs; tasks of the same name count together
fn missing_helpers(slots: &[Slot], now: i64) -> Vec<MissingHelpers> {
    let mut missing: Vec<MissingHelpers> = Vec::new();
    for slot in slots.iter().filter(|slot| slot.task.starts > now) {
        let left = slot.left(None);
        if left == 0 {
            continue;
        }
        let same = |one: &&mut MissingHelpers| {
            one.title == slot.task.title && one.supplies == slot.task.supplies
        };
        match missing.iter_mut().find(same) {
            Some(one) => one.missing += left,
            None => missing.push(MissingHelpers {
                title: slot.task.title.clone(),
                missing: left,
                supplies: slot.task.supplies,
            }),
        }
    }
    missing.sort_by_key(|one| (one.supplies, -one.missing));
    missing
}

/// The figures of the organizer's overview and the step that is due. For the whole team;
/// the revenue only with the right to the cash summary.
async fn get_overview(ctx: &mut Ctx, args: EventArgs) -> AppResult<Overview> {
    let id = args.event_id.0;
    let user = require_team(ctx, id).await?;
    ctx.read(Topic::Event(id));
    ctx.read(Topic::Promo(id));
    let event = docs::require_event(ctx, id).await?;
    let sees_revenue = permissions(ctx.conn(), id, user)
        .await?
        .contains(&Permission::CashSummary);
    let promoted: bool = sql_scalar!(
        fetch_one,
        ctx.conn(),
        "SELECT EXISTS (SELECT 1 FROM event_promos WHERE event_id = $1)",
        id
    );
    let items: ItemCounts = sql_as!(
        fetch_one,
        ctx.conn(),
        sqlx::AssertSqlSafe(format!(
            "SELECT count(*) AS total,
                count(*) FILTER (WHERE status = 'announced') AS announced,
                count(*) FILTER (WHERE status = 'available') AS available,
                count(*) FILTER (WHERE status = 'available' AND {RELEASED}) AS released,
                count(*) FILTER (WHERE status = 'sold') AS sold,
                count(*) FILTER (WHERE status = 'returned') AS returned,
                count(*) FILTER (WHERE status = 'donated') AS donated
         FROM event_products ep WHERE event_id = $1"
        )),
        id
    );
    let vendors = load_vendors_with_calculations(ctx, id).await?;
    let sales = sales_totals(ctx, id, None).await?;
    let features = event.resolved_features();
    let (applications, to_confirm, to_check): (i64, i64, i64) = sql_as!(
        fetch_one,
        ctx.conn(),
        "SELECT (SELECT count(*) FROM event_applications WHERE event_id = $1 AND status = 'open'),
                count(*) FILTER (WHERE NOT n.confirmed AND t.starts > $2),
                count(*) FILTER (WHERE NOT n.attended AND n.user_id IS NOT NULL AND t.starts <= $2)
         FROM volunteer_entries n JOIN volunteer_tasks t ON t.id = n.task_id
         WHERE n.event_id = $1",
        id,
        Utc::now().timestamp_millis()
    );
    let sellers_without_items = sellers_without_items(ctx.conn(), id).await?.len();
    let labels_to_print = sellers_without_printer(ctx, &event)
        .await?
        .into_values()
        .filter(|missing| *missing)
        .count();
    let slots = match features.volunteer_plan {
        true => volunteers::slots(ctx, id).await?,
        false => Vec::new(),
    };
    let by_shifts = features
        .fee_groups
        .iter()
        .any(|group| group.assignment == FeeGroupAssignment::Shifts);
    let with_money = vendors.iter().filter(|vendor| vendor.has_money);
    Ok(Overview {
        promoted,
        sellers: vendors.iter().filter(|vendor| vendor.sells).count(),
        helpers: vendors.iter().filter(|vendor| vendor.is_helper).count(),
        places_taken: event.seller_count,
        places: event.vendor_limit.filter(|limit| *limit > 0),
        items,
        to_settle: with_money.clone().count(),
        settled: with_money.clone().filter(|vendor| vendor.paid).count(),
        to_transfer: with_money
            .filter(|vendor| vendor.goes_by_transfer())
            .count(),
        purchases: sales.purchases,
        items_sold: sales.items,
        unassigned_items: sales.unassigned_items,
        revenue: sees_revenue.then_some(sales.revenue),
        open_conflicts: open_conflicts(ctx, id).await?,
        sellers_without_items,
        labels_to_print,
        applications,
        missing_helpers: missing_helpers(&slots, Utc::now().timestamp_millis()),
        helpers_to_confirm: if features.volunteer_plan {
            to_confirm
        } else {
            0
        },
        helpers_to_check: if features.volunteer_plan && by_shifts {
            to_check
        } else {
            0
        },
    })
}

/// Half an hour of selling
#[derive(Serialize, sqlx::FromRow)]
struct TimelineStep {
    #[serde(with = "ms")]
    at: DateTime<Utc>,
    revenue: Decimal,
    items: i64,
}

/// What was sold per half hour, only those with sales, the earliest first. An offline sale
/// counts when the buyer paid.
async fn get_timeline(ctx: &mut Ctx, args: EventArgs) -> AppResult<Vec<TimelineStep>> {
    let event = args.event_id.0;
    require_permission(ctx, event, Permission::CashSummary).await?;
    Ok(sql_as!(
        fetch_all,
        ctx.conn(),
        "SELECT date_bin('30 minutes', created_at, 'epoch') AS at,
                sum(total_amount) AS revenue, count(*) AS items
         FROM purchases WHERE event_id = $1 GROUP BY 1 ORDER BY 1",
        event
    ))
}

#[skip_serializing_none]
#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
struct Cashier {
    /// Missing in the row of what belongs to nobody known
    user_id: Option<Uuid>,
    /// Missing without one, or once the account is deleted
    name: Option<String>,
    deleted: bool,
    purchases: i64,
    items: i64,
    unassigned_items: i64,
    /// What came into the till; of a direct sale only the commission
    cash: Decimal,
    /// ... and over the card terminal
    card: Decimal,
    /// When the last booking arrived here; an offline sale arrives later than it was made
    #[serde(with = "ms_opt")]
    last_booking_at: Option<DateTime<Utc>>,
}

#[skip_serializing_none]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Cashiers {
    cashiers: Vec<Cashier>,
    /// Sales whose cashier is not known: from before the desks recorded who sells
    unassigned: Option<Cashier>,
    /// All of the above together, the same as in the cash summary
    total_cash: Decimal,
    total_card: Decimal,
    open_conflicts: i64,
}

/// What each person at the cash desks took. Offline sales belong to who sent them in, which
/// is who was signed in at that desk. Someone whose sales were all undone stays in the list:
/// their last booking still says when the desk was heard of.
async fn get_cashiers(ctx: &mut Ctx, args: EventArgs) -> AppResult<Cashiers> {
    let event = args.event_id.0;
    require_permission(ctx, event, Permission::CashSummary).await?;
    let rows: Vec<Cashier> = sql_as!(
        fetch_all,
        ctx.conn(),
        sqlx::AssertSqlSafe(format!(
            "SELECT s.user_id, u.name, (u.id IS NULL OR u.anonymized_at IS NOT NULL) AS deleted,
                    s.purchases, s.items, s.unassigned_items, s.cash, s.card,
                    s.last_booking_at
             FROM (
               SELECT d.user_id, count(DISTINCT p.desk_sale_id) AS purchases,
                      count(p.id) AS items,
                      count(p.id) FILTER (WHERE d.id IS NULL) AS unassigned_items,
                      COALESCE(sum({TAKEN_SQL}) FILTER (WHERE p.payment_method = 'cash'), 0) AS cash,
                      COALESCE(sum({TAKEN_SQL}) FILTER (WHERE p.payment_method = 'card'), 0) AS card,
                      -- A sale that could not be booked at all is no booking
                      max(COALESCE(d.created_at, p.created_at)) FILTER (
                        WHERE p.id IS NOT NULL OR NOT EXISTS (
                          SELECT 1 FROM sale_conflicts c WHERE c.desk_sale_id = d.id)
                      ) AS last_booking_at
               FROM (SELECT * FROM desk_sales WHERE event_id = $1) d
               FULL JOIN (SELECT * FROM purchases WHERE event_id = $1) p ON p.desk_sale_id = d.id
               GROUP BY d.user_id
             ) s LEFT JOIN users u ON u.id = s.user_id
             ORDER BY u.name, s.user_id"
        )),
        event
    );
    let (known, unknown): (Vec<_>, Vec<_>) =
        rows.into_iter().partition(|row| row.user_id.is_some());
    let unassigned = unknown.into_iter().next().filter(|row| row.items > 0);
    let all = || known.iter().chain(&unassigned);
    Ok(Cashiers {
        total_cash: all().map(|row| row.cash).sum(),
        total_card: all().map(|row| row.card).sum(),
        open_conflicts: open_conflicts(ctx, event).await?,
        cashiers: known,
        unassigned,
    })
}

#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
struct EarlierEvent {
    #[serde(rename = "_id")]
    id: Uuid,
    title: String,
    #[serde(with = "ms")]
    start_date: DateTime<Utc>,
}

/// Bazaars that began before this one and whose cash summary the user may see, the latest
/// first. An administrator without a role there gets those of the same organizer.
async fn get_earlier_events(ctx: &mut Ctx, args: EventArgs) -> AppResult<Vec<EarlierEvent>> {
    let event = args.event_id.0;
    let user = require_permission(ctx, event, Permission::CashSummary).await?;
    ctx.read(Topic::User(user));
    let admin = is_platform_admin(ctx.conn(), Some(user)).await?;
    Ok(sql_as!(
        fetch_all,
        ctx.conn(),
        // The rights as in event_roles::team_permissions: none stored means all
        "SELECT e.id, e.title, e.start_date
         FROM events e JOIN events this ON this.id = $1
         WHERE e.id <> this.id AND e.start_date < this.start_date
           AND (EXISTS (SELECT 1 FROM event_roles r
                        WHERE r.event_id = e.id AND r.user_id = $2
                          AND (r.role = 'organizer' OR r.role = 'coorganizer'
                               AND (r.permissions IS NULL
                                    OR 'cashSummary' = ANY(r.permissions || r.shift_permissions))))
                OR $3 AND e.organizer_id = this.organizer_id)
         ORDER BY e.start_date DESC, e.id LIMIT $4",
        event,
        user,
        admin,
        MAX_EARLIER_EVENTS
    ))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct CompareArgs {
    event_id: Id,
    earlier_event_id: Id,
    /// Minutes since the start as the page counts them. The time comes from the server; a
    /// new minute only makes the page ask again, because the earlier figures go on too
    #[serde(rename = "minute")]
    _minute: Option<i64>,
}

#[skip_serializing_none]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ComparedEvent {
    title: String,
    #[serde(with = "ms")]
    start_date: DateTime<Utc>,
    #[serde(with = "ms")]
    end_date: DateTime<Utc>,
    /// Sales up to here count; missing: all of them
    #[serde(with = "ms_opt")]
    until: Option<DateTime<Utc>>,
    sales: SalesTotals,
}

#[skip_serializing_none]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Comparison {
    #[serde(with = "ms")]
    as_of: DateTime<Utc>,
    current: ComparedEvent,
    earlier: ComparedEvent,
    /// While the bazaar runs: how the earlier one ended
    earlier_final: Option<SalesTotals>,
    open_conflicts: i64,
}

/// The sales of a bazaar and of an earlier one the same time after their starts; once the
/// bazaar is over, both final figures. Needs the right to the cash summary at both.
async fn compare(ctx: &mut Ctx, args: CompareArgs) -> AppResult<Comparison> {
    let (id, earlier_id) = (args.event_id.0, args.earlier_event_id.0);
    require_permission(ctx, id, Permission::CashSummary).await?;
    require_permission(ctx, earlier_id, Permission::CashSummary).await?;
    let event = docs::require_event(ctx, id).await?;
    let earlier = docs::require_event(ctx, earlier_id).await?;
    if earlier.start_date >= event.start_date {
        return Err(AppError::bad_request("insights.notEarlier"));
    }
    let as_of = Utc::now();
    let running = as_of <= event.end_date;
    let elapsed = (as_of - event.start_date).max(chrono::Duration::zero());
    // Past its end the earlier one is over: all its sales count, also those rung up later
    let until = running
        .then(|| earlier.start_date + elapsed)
        .filter(|until| *until < earlier.end_date);
    let current_sales = sales_totals(ctx, id, None).await?;
    let earlier_sales = sales_totals(ctx, earlier_id, until).await?;
    let earlier_final = match running {
        true => Some(sales_totals(ctx, earlier_id, None).await?),
        false => None,
    };
    Ok(Comparison {
        as_of,
        current: ComparedEvent {
            title: event.title,
            start_date: event.start_date,
            end_date: event.end_date,
            until: running.then_some(as_of),
            sales: current_sales,
        },
        earlier: ComparedEvent {
            title: earlier.title,
            start_date: earlier.start_date,
            end_date: earlier.end_date,
            until,
            sales: earlier_sales,
        },
        earlier_final,
        open_conflicts: open_conflicts(ctx, id).await?,
    })
}
