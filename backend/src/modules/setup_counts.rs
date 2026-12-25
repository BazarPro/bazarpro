//! How many items of each size and category a bazaar has, to plan tables and clothes rails
//! before the set-up (#424).

use serde::{Deserialize, Serialize};
use serde_with::skip_serializing_none;
use uuid::Uuid;

use super::event_roles::require_team;
use crate::error::AppResult;
use crate::realtime::Topic;
use crate::register;
use crate::rpc::{Ctx, Registry};
use crate::shape::Id;

pub fn register(registry: &mut Registry) {
    register!(registry, Query "eventProducts.getSetupCounts" => get_setup_counts);
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct EventArgs {
    event_id: Id,
}

#[skip_serializing_none]
#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
struct SetupCount {
    category_id: Uuid,
    /// As the seller typed it; none: the item has no size
    size: Option<String>,
    /// All but rejected items; withdrawn ones are gone from the bazaar anyway
    registered: i64,
    /// Handed in, whether still there, sold or back with the seller
    accepted: i64,
}

/// Numbers only, no sellers: any member of the team may see and print them. The app counts
/// the same way in its item list (src/lib/setupCounts.ts), so both show the same numbers.
async fn get_setup_counts(ctx: &mut Ctx, args: EventArgs) -> AppResult<Vec<SetupCount>> {
    let event = args.event_id.0;
    require_team(ctx, event).await?;
    ctx.read(Topic::Event(event));
    Ok(sql_as!(
        fetch_all,
        ctx.conn(),
        "SELECT p.category_id, NULLIF(btrim(p.attributes->>'size'), '') AS size,
           count(*) AS registered,
           count(*) FILTER (WHERE ep.status <> 'announced') AS accepted
         FROM event_products ep JOIN products p ON p.id = ep.product_id
         WHERE ep.event_id = $1 AND ep.status <> 'rejected'
         GROUP BY 1, 2 ORDER BY 1, 2",
        event
    ))
}
