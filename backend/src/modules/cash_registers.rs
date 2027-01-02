//! Cash registers (Kassen): a till with its change money. Whoever sells or pays out picks one,
//! and the next shift takes over the same one, so the takings belong to the till. What a
//! booking went into is kept with it (`booking_register` in SQL): the desk names the register
//! of its device, not of the account, because several devices may share one account.
//!
//! A bazaar without registers works as before. With exactly one, everything belongs to it.

use std::collections::HashMap;

use chrono::{DateTime, Utc};
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};
use serde_with::skip_serializing_none;
use sqlx::PgConnection;
use uuid::Uuid;

use super::docs::{self, TAKEN_SQL};
use super::event_roles::{Permission, require_any_permission, require_permission};
use crate::error::{AppError, AppResult};
use crate::realtime::Topic;
use crate::register;
use crate::rpc::{Ctx, Registry};
use crate::shape::{Id, ms, ms_opt};

pub fn register(registry: &mut Registry) {
    register!(registry, Query "cashRegisters.list" => list);
    register!(registry, Query "cashRegisters.getSummary" => get_summary);
    register!(registry, Mutation "cashRegisters.save" => save);
    register!(registry, Mutation "cashRegisters.remove" => remove);
    register!(registry, Mutation "cashRegisters.take" => take);
    register!(registry, Mutation "cashRegisters.leave" => leave);
    register!(registry, Mutation "cashRegisters.count" => count);
}

/// Everyone who takes or hands out money
const AT_REGISTER: [Permission; 4] = [
    Permission::Sale,
    Permission::Payout,
    Permission::Intake,
    Permission::CashSummary,
];
/// More tills than any hall has
const MAX_REGISTERS: i64 = 30;
const MAX_NAME: usize = 40;
const MAX_AMOUNT: Decimal = Decimal::from_parts(999_999, 0, 0, false, 0);

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct EventArgs {
    event_id: Id,
}

#[skip_serializing_none]
#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
struct Register {
    #[serde(rename = "_id")]
    id: Uuid,
    name: String,
    /// Who is at it now
    holder: Option<String>,
    /// ... and that is who asks
    mine: bool,
    #[serde(with = "ms_opt")]
    since: Option<DateTime<Utc>>,
}

/// The registers to pick one from, without any amount.
async fn list(ctx: &mut Ctx, args: EventArgs) -> AppResult<Vec<Register>> {
    let event = args.event_id.0;
    let user = require_any_permission(ctx, event, &AT_REGISTER, "auth.forbidden").await?;
    Ok(sql_as!(
        fetch_all,
        ctx.conn(),
        "SELECT r.id, r.name, u.name AS holder, s.user_id IS NOT DISTINCT FROM $2 AS mine,
                s.started_at AS since
         FROM cash_registers r
         LEFT JOIN cash_register_shifts s ON s.register_id = r.id AND s.ended_at IS NULL
         LEFT JOIN users u ON u.id = s.user_id
         WHERE r.event_id = $1 ORDER BY r.created_at, r.id",
        event,
        user
    ))
}

/// What went through a register, without its change money
#[derive(Serialize, Default, Clone, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
struct Takings {
    /// Sales in cash; of a direct sale only the commission
    cash: Decimal,
    /// On the organizer's account, not in the till
    card: Decimal,
    purchases: i64,
    /// Handed to sellers
    paid_out: Decimal,
    /// Fees sellers paid at the intake or when settled
    fees: Decimal,
}

impl Takings {
    fn in_till(&self) -> Decimal {
        self.cash + self.fees - self.paid_out
    }
    fn is_empty(&self) -> bool {
        self.purchases == 0 && self.in_till().is_zero() && self.paid_out.is_zero()
    }
}

#[skip_serializing_none]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Shift {
    /// Missing once the account is deleted
    name: Option<String>,
    #[serde(with = "ms")]
    started_at: DateTime<Utc>,
    #[serde(with = "ms_opt")]
    ended_at: Option<DateTime<Utc>>,
    /// Taken in cash and by card in this time
    taken: Decimal,
    purchases: i64,
}

#[skip_serializing_none]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Count {
    amount: Decimal,
    /// What should have been in it when it was counted
    expected: Decimal,
    #[serde(with = "ms")]
    at: DateTime<Utc>,
    by: Option<String>,
}

#[skip_serializing_none]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct RegisterSummary {
    #[serde(rename = "_id")]
    id: Uuid,
    name: String,
    /// The change money
    opening_float: Decimal,
    #[serde(flatten)]
    takings: Takings,
    /// What should be in it now
    expected: Decimal,
    counted: Option<Count>,
    /// The latest first
    shifts: Vec<Shift>,
}

#[skip_serializing_none]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Summary {
    registers: Vec<RegisterSummary>,
    /// Bookings of desks that named no register; missing without any
    unassigned: Option<Takings>,
    /// All change money
    total_float: Decimal,
    /// What should be in all tills together
    total_expected: Decimal,
}

/// The money by register; `None` is what no register was named for.
async fn takings(
    conn: &mut PgConnection,
    event: Uuid,
) -> sqlx::Result<HashMap<Option<Uuid>, Takings>> {
    // What a paid out seller owed came in, the rest went out; transfers touch no till
    let rows: Vec<(Option<Uuid>, Decimal, Decimal, i64, Decimal, Decimal)> = sql_as!(
        fetch_all,
        conn,
        sqlx::AssertSqlSafe(format!(
            "SELECT register_id, sum(cash), sum(card), sum(purchases)::bigint, sum(paid_out), sum(fees)
             FROM (
               SELECT d.register_id,
                      COALESCE(sum({TAKEN_SQL}) FILTER (WHERE p.payment_method = 'cash'), 0) AS cash,
                      COALESCE(sum({TAKEN_SQL}) FILTER (WHERE p.payment_method = 'card'), 0) AS card,
                      count(DISTINCT p.desk_sale_id) AS purchases, 0 AS paid_out, 0 AS fees
               FROM purchases p LEFT JOIN desk_sales d ON d.id = p.desk_sale_id
               WHERE p.event_id = $1 GROUP BY d.register_id
               UNION ALL
               SELECT payout_register_id, 0, 0, 0,
                      COALESCE(sum(payout_amount) FILTER (WHERE payout_amount > 0), 0),
                      COALESCE(-sum(payout_amount) FILTER (WHERE payout_amount < 0), 0)
               FROM event_sellers
               WHERE event_id = $1 AND payout_received AND NOT paid_by_transfer
               GROUP BY payout_register_id
               UNION ALL
               SELECT register_id, 0, 0, 0, 0, sum(amount) FROM fee_payments
               WHERE event_id = $1 AND method = 'cash' GROUP BY register_id
             ) bookings GROUP BY register_id"
        )),
        event
    );
    Ok(rows
        .into_iter()
        .map(|(register, cash, card, purchases, paid_out, fees)| {
            let takings = Takings {
                cash,
                card,
                purchases,
                paid_out,
                fees,
            };
            (register, takings)
        })
        .collect())
}

#[derive(sqlx::FromRow)]
struct Row {
    id: Uuid,
    name: String,
    opening_float: Decimal,
    counted_amount: Option<Decimal>,
    counted_expected: Option<Decimal>,
    counted_at: Option<DateTime<Utc>>,
    counted_by: Option<String>,
}

#[derive(sqlx::FromRow)]
struct ShiftRow {
    register_id: Uuid,
    name: Option<String>,
    started_at: DateTime<Utc>,
    ended_at: Option<DateTime<Utc>>,
    taken: Decimal,
    purchases: i64,
}

/// Per register its change money, what went in and out, what should be in it, the last count
/// and who was at it.
async fn get_summary(ctx: &mut Ctx, args: EventArgs) -> AppResult<Summary> {
    let event = args.event_id.0;
    require_permission(ctx, event, Permission::CashSummary).await?;
    let rows: Vec<Row> = sql_as!(
        fetch_all,
        ctx.conn(),
        "SELECT r.id, r.name, r.opening_float, r.counted_amount, r.counted_expected,
                r.counted_at, u.name AS counted_by
         FROM cash_registers r LEFT JOIN users u ON u.id = r.counted_by
         WHERE r.event_id = $1 ORDER BY r.created_at, r.id",
        event
    );
    let shifts: Vec<ShiftRow> = sql_as!(
        fetch_all,
        ctx.conn(),
        sqlx::AssertSqlSafe(format!(
            "SELECT s.register_id, u.name, s.started_at, s.ended_at,
                    COALESCE(sum({TAKEN_SQL}), 0) AS taken,
                    count(DISTINCT p.desk_sale_id) AS purchases
             FROM cash_register_shifts s
             JOIN cash_registers r ON r.id = s.register_id
             LEFT JOIN users u ON u.id = s.user_id
             LEFT JOIN desk_sales d ON d.register_id = s.register_id AND d.sold_at >= s.started_at
               AND (s.ended_at IS NULL OR d.sold_at < s.ended_at)
             LEFT JOIN purchases p ON p.desk_sale_id = d.id
             WHERE r.event_id = $1 GROUP BY s.id, u.name ORDER BY s.started_at DESC, s.id"
        )),
        event
    );
    let mut takings = takings(ctx.conn(), event).await?;
    let unassigned = takings.remove(&None).filter(|rest| !rest.is_empty());
    let mut by_register: HashMap<Uuid, Vec<Shift>> = HashMap::new();
    for shift in shifts {
        by_register
            .entry(shift.register_id)
            .or_default()
            .push(Shift {
                name: shift.name,
                started_at: shift.started_at,
                ended_at: shift.ended_at,
                taken: shift.taken,
                purchases: shift.purchases,
            });
    }
    let registers: Vec<RegisterSummary> = rows
        .into_iter()
        .map(|row| {
            let takings = takings.remove(&Some(row.id)).unwrap_or_default();
            let counted = match (row.counted_amount, row.counted_expected, row.counted_at) {
                (Some(amount), Some(expected), Some(at)) => Some(Count {
                    amount,
                    expected,
                    at,
                    by: row.counted_by,
                }),
                _ => None,
            };
            RegisterSummary {
                expected: row.opening_float + takings.in_till(),
                shifts: by_register.remove(&row.id).unwrap_or_default(),
                id: row.id,
                name: row.name,
                opening_float: row.opening_float,
                takings,
                counted,
            }
        })
        .collect();
    let rest = unassigned.as_ref().map_or(Decimal::ZERO, Takings::in_till);
    Ok(Summary {
        total_float: registers.iter().map(|one| one.opening_float).sum(),
        total_expected: registers.iter().map(|one| one.expected).sum::<Decimal>() + rest,
        registers,
        unassigned,
    })
}

fn amount(value: Decimal) -> AppResult<Decimal> {
    if value < Decimal::ZERO || value > MAX_AMOUNT || value.normalize().scale() > 2 {
        return Err(AppError::bad_request("register.invalidAmount"));
    }
    Ok(value)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SaveArgs {
    event_id: Id,
    /// Missing: a new one
    register_id: Option<Id>,
    name: String,
    /// The change money
    opening_float: Decimal,
}

/// Creates a register or changes its name and change money.
async fn save(ctx: &mut Ctx, args: SaveArgs) -> AppResult<Uuid> {
    let event = args.event_id.0;
    require_permission(ctx, event, Permission::CashSummary).await?;
    docs::require_event(ctx, event).await?;
    let name = args.name.trim();
    if name.is_empty() || name.chars().count() > MAX_NAME {
        return Err(AppError::bad_request("register.invalidName"));
    }
    let float = amount(args.opening_float)?;
    let others: Vec<(Uuid, String)> = sql_as!(
        fetch_all,
        ctx.conn(),
        "SELECT id, name FROM cash_registers WHERE event_id = $1 AND id IS DISTINCT FROM $2",
        event,
        args.register_id.map(|id| id.0)
    );
    if others
        .iter()
        .any(|(_, other)| other.to_lowercase() == name.to_lowercase())
    {
        return Err(AppError::bad_request("register.nameTaken"));
    }
    let id = match args.register_id {
        Some(id) => sql_scalar!(
            fetch_optional,
            ctx.conn(),
            "UPDATE cash_registers SET name = $3, opening_float = $4
             WHERE id = $2 AND event_id = $1 RETURNING id",
            event,
            id.0,
            name,
            float
        )
        .ok_or_else(gone)?,
        None => {
            if others.len() as i64 >= MAX_REGISTERS {
                return Err(AppError::bad_request("register.tooMany"));
            }
            let id: Uuid = sql_scalar!(
                fetch_one,
                ctx.conn(),
                "INSERT INTO cash_registers (event_id, name, opening_float) VALUES ($1, $2, $3)
                 RETURNING id",
                event,
                name,
                float
            );
            if others.is_empty() {
                adopt(ctx, event, id).await?;
            }
            id
        }
    };
    ctx.touch(Topic::Event(event));
    Ok(id)
}

/// The first register of a bazaar: what was booked before went into the one till there was.
async fn adopt(ctx: &mut Ctx, event: Uuid, register: Uuid) -> AppResult<()> {
    for sql in [
        "UPDATE desk_sales SET register_id = $2 WHERE event_id = $1",
        "UPDATE fee_payments SET register_id = $2 WHERE event_id = $1",
        "UPDATE event_sellers SET payout_register_id = $2 WHERE event_id = $1 AND payout_received",
    ] {
        sql_exec!(ctx.conn(), sql, event, register);
    }
    Ok(())
}

fn gone() -> AppError {
    AppError::not_found("register.gone")
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct RegisterArgs {
    event_id: Id,
    register_id: Id,
}

/// Only one without any booking: the money of the others has to be accounted for.
async fn remove(ctx: &mut Ctx, args: RegisterArgs) -> AppResult<()> {
    let (event, register) = (args.event_id.0, args.register_id.0);
    require_permission(ctx, event, Permission::CashSummary).await?;
    let used: bool = sql_scalar!(
        fetch_one,
        ctx.conn(),
        "SELECT EXISTS (SELECT 1 FROM desk_sales WHERE register_id = $1)
             OR EXISTS (SELECT 1 FROM fee_payments WHERE register_id = $1)
             OR EXISTS (SELECT 1 FROM event_sellers WHERE payout_register_id = $1)",
        register
    );
    if used {
        return Err(AppError::bad_request("register.used"));
    }
    let removed = sql_exec!(
        ctx.conn(),
        "DELETE FROM cash_registers WHERE id = $2 AND event_id = $1",
        event,
        register
    );
    if removed.rows_affected() == 0 {
        return Err(gone());
    }
    ctx.touch(Topic::Event(event));
    Ok(())
}

/// Whoever asks is at this register from now on: the shift of the one before them ends, and
/// their own at another register too.
async fn take(ctx: &mut Ctx, args: RegisterArgs) -> AppResult<()> {
    let (event, register) = (args.event_id.0, args.register_id.0);
    let user = require_any_permission(ctx, event, &AT_REGISTER, "auth.forbidden").await?;
    let holder: Option<Uuid> = sql_scalar!(
        fetch_optional,
        ctx.conn(),
        "SELECT s.user_id FROM cash_registers r
         LEFT JOIN cash_register_shifts s ON s.register_id = r.id AND s.ended_at IS NULL
         WHERE r.id = $2 AND r.event_id = $1",
        event,
        register
    )
    .ok_or_else(gone)?;
    if holder == Some(user) {
        return Ok(());
    }
    sql_exec!(
        ctx.conn(),
        "UPDATE cash_register_shifts s SET ended_at = now() FROM cash_registers r
         WHERE r.id = s.register_id AND r.event_id = $1 AND s.ended_at IS NULL
           AND (r.id = $2 OR s.user_id = $3)",
        event,
        register,
        user
    );
    sql_exec!(
        ctx.conn(),
        "INSERT INTO cash_register_shifts (register_id, user_id) VALUES ($1, $2)",
        register,
        user
    );
    ctx.touch(Topic::Event(event));
    Ok(())
}

/// Ends the own shift at the register, without anyone taking over yet.
async fn leave(ctx: &mut Ctx, args: RegisterArgs) -> AppResult<()> {
    let (event, register) = (args.event_id.0, args.register_id.0);
    let user = require_any_permission(ctx, event, &AT_REGISTER, "auth.forbidden").await?;
    let ended = sql_exec!(
        ctx.conn(),
        "UPDATE cash_register_shifts s SET ended_at = now() FROM cash_registers r
         WHERE r.id = s.register_id AND r.event_id = $1 AND r.id = $2 AND s.user_id = $3
           AND s.ended_at IS NULL",
        event,
        register,
        user
    );
    if ended.rows_affected() > 0 {
        ctx.touch(Topic::Event(event));
    }
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct CountArgs {
    event_id: Id,
    register_id: Id,
    /// Missing: takes the count back
    amount: Option<Decimal>,
}

/// Notes what was counted in the register. What should be in it is kept as it was at that
/// moment, so a later sale does not turn into a difference.
async fn count(ctx: &mut Ctx, args: CountArgs) -> AppResult<()> {
    let (event, register) = (args.event_id.0, args.register_id.0);
    let user = require_permission(ctx, event, Permission::CashSummary).await?;
    let counted = args.amount.map(amount).transpose()?;
    let float: Decimal = sql_scalar!(
        fetch_optional,
        ctx.conn(),
        "SELECT opening_float FROM cash_registers WHERE id = $2 AND event_id = $1",
        event,
        register
    )
    .ok_or_else(gone)?;
    let expected = match counted {
        Some(_) => {
            let mut takings = takings(ctx.conn(), event).await?;
            let own = takings.remove(&Some(register)).unwrap_or_default();
            Some(float + own.in_till())
        }
        None => None,
    };
    sql_exec!(
        ctx.conn(),
        "UPDATE cash_registers SET counted_amount = $2, counted_expected = $3,
           counted_at = CASE WHEN $2::numeric IS NOT NULL THEN now() END,
           counted_by = CASE WHEN $2::numeric IS NOT NULL THEN $4::uuid END
         WHERE id = $1",
        register,
        counted,
        expected,
        user
    );
    ctx.touch(Topic::Event(event));
    Ok(())
}
