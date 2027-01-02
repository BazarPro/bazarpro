//! The integration tests as one binary: linked once instead of once per file, and all
//! tests run in parallel (separate binaries run one after the other). tests/pool.rs
//! stays a binary of its own, see there.

#[path = "../common/mod.rs"]
#[macro_use]
mod common;

mod account_deletion;
mod auth;
mod bazaar_alerts;
mod broadcasts;
mod cash_registers;
mod categories;
mod category_limits;
mod demo;
mod demo_tools;
mod desk_fixes;
mod documents;
mod donations;
mod event_applications;
mod event_invitations;
mod event_roles;
mod event_seller;
mod events;
mod feature_flags;
mod fee_groups;
mod fee_payments;
mod helper_permissions;
mod helpers_only;
mod import;
mod infrastructure;
mod insights;
mod instance;
mod invitation_lists;
mod item_import;
mod labels;
mod leftovers;
mod moderation;
mod moderation_bans;
mod notifications;
mod offers;
mod offline;
mod participation;
mod payouts;
mod pickup_passes;
mod product_questions;
mod products;
mod promos;
mod publication;
mod purchases;
mod query_cache;
mod query_counts;
mod receipts;
mod regional_sellers;
mod reminders;
mod reservations;
mod retention;
mod sale_snapshots;
mod seed;
mod seller_notes;
mod services;
mod setup_counts;
mod site_pages;
mod slots;
mod storage;
mod sumup;
mod undo_acceptance;
mod users;
mod volunteer_guests;
mod walk_in_sellers;
