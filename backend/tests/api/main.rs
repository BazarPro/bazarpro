//! The integration tests as one binary: linked once instead of once per file, and all
//! tests run in parallel (separate binaries run one after the other). tests/pool.rs
//! stays a binary of its own, see there.

#[path = "../common/mod.rs"]
#[macro_use]
mod common;

mod account_deletion;
mod auth;
mod broadcasts;
mod categories;
mod category_limits;
mod demo;
mod demo_tools;
mod event_invitations;
mod event_roles;
mod event_seller;
mod events;
mod feature_flags;
mod fee_groups;
mod helper_permissions;
mod import;
mod infrastructure;
mod instance;
mod invitation_lists;
mod item_import;
mod leftovers;
mod moderation;
mod notifications;
mod offers;
mod offline;
mod participation;
mod product_questions;
mod products;
mod promos;
mod publication;
mod purchases;
mod query_cache;
mod query_counts;
mod regional_sellers;
mod reminders;
mod retention;
mod sale_snapshots;
mod seed;
mod services;
mod setup_counts;
mod site_pages;
mod storage;
mod sumup;
mod users;
mod walk_in_sellers;
