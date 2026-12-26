//! Who an item is promised to when the cash desk sells it: held by a reservation (#430) or
//! at a price agreed online (#474). One check for both: the desk sells it to that person, or
//! on purpose to somebody else.

use axum::http::StatusCode;
use chrono::Utc;
use uuid::Uuid;

use super::berlin_time::format_time;
use super::docs::EventProduct;
use super::notifications::format_euro;
use super::{offers, reservations};
use crate::error::{AppError, AppResult};
use crate::rpc::Ctx;

/// What the desk says about the promises when it sells an item.
#[derive(Default)]
pub struct AtSale {
    /// Picked up with this reservation
    pub reservation: Option<Uuid>,
    /// Sold at the price of this offer
    pub offer: Option<Uuid>,
    /// Reservations and offers the team was asked about and sells the item despite
    pub despite: Vec<Uuid>,
}

/// Before the desk sells an item: refuses one promised to somebody else.
pub async fn at_sale(ctx: &mut Ctx, relation: &EventProduct, desk: AtSale) -> AppResult<()> {
    let hold = reservations::hold_of(ctx, relation.id).await?;
    // Out of time: `sweep` just has not come by yet
    let hold = hold.filter(|hold| hold.until > Utc::now() && !desk.despite.contains(&hold.id));
    if let Some(hold) = hold.filter(|hold| desk.reservation != Some(hold.id)) {
        return Err(match hold.number {
            Some(number) => refused("checkout.reserved", &[("number", &number.to_string())]),
            None => refused(
                "checkout.beingReserved",
                &[("time", &format_time(hold.until))],
            ),
        });
    }
    let agreed = offers::agreed_for(ctx, relation.id).await?;
    let agreed = agreed
        .into_iter()
        .find(|offer| desk.offer != Some(offer.id) && !desk.despite.contains(&offer.id));
    if let Some(offer) = agreed {
        return Err(refused(
            "checkout.priceAgreed",
            &[
                ("amount", &format_euro(offer.amount)),
                ("code", &offers::offer_code(offer.id)),
            ],
        ));
    }
    if let Some(reservation) = desk.reservation {
        reservations::pick_up(ctx, relation.id, reservation).await?;
    }
    Ok(())
}

fn refused(code: &'static str, details: &[(&'static str, &str)]) -> AppError {
    AppError::coded(StatusCode::CONFLICT, code, details)
}
