//! The caller's organization: its name and members. With Supabase sign-in, organizations
//! and memberships are Kwil's own, so they are managed here.

use crate::auth::Ctx;
use crate::error::{AppError, AppResult};
use crate::state::AppState;
use axum::extract::{Path, State};
use axum::Json;
use serde::Deserialize;
use serde_json::{json, Value};
use uuid::Uuid;

pub async fn get_org(State(state): State<AppState>, ctx: Ctx) -> AppResult<Json<Value>> {
    let name: String = sqlx::query_scalar("select name from organizations where id = $1").bind(ctx.org_id).fetch_one(&state.db).await?;
    let members: Vec<(Uuid, Option<String>, Option<String>, String)> = sqlx::query_as(
        "select u.id, u.email, u.name, m.role from memberships m join users u on u.id = m.user_id where m.org_id = $1 order by m.role desc, u.email",
    )
    .bind(ctx.org_id)
    .fetch_all(&state.db)
    .await?;
    Ok(Json(json!({
        "id": ctx.org_id,
        "name": name,
        "role": ctx.role,
        "members": members.iter().map(|(id, email, name, role)| json!({ "user_id": id, "email": email, "name": name, "role": role, "you": *id == ctx.user_id })).collect::<Vec<_>>(),
    })))
}

#[derive(Deserialize)]
pub struct Rename {
    name: String,
}

pub async fn rename_org(State(state): State<AppState>, ctx: Ctx, Json(b): Json<Rename>) -> AppResult<Json<Value>> {
    ctx.require_owner()?;
    let name = b.name.trim();
    if name.is_empty() || name.chars().count() > 80 {
        return Err(AppError::bad_request("the name must be 1 to 80 characters"));
    }
    sqlx::query("update organizations set name = $2 where id = $1").bind(ctx.org_id).bind(name).execute(&state.db).await?;
    Ok(Json(json!({ "name": name })))
}

#[derive(Deserialize)]
pub struct NewMember {
    email: String,
    #[serde(default)]
    role: Option<String>,
}

/// Adds someone who has already signed in to Kwil at least once.
pub async fn add_member(State(state): State<AppState>, ctx: Ctx, Json(b): Json<NewMember>) -> AppResult<Json<Value>> {
    ctx.require_owner()?;
    let role = match b.role.as_deref() {
        Some("owner") => "owner",
        Some("member") | None => "member",
        Some(other) => return Err(AppError::bad_request(format!("unknown role {other}"))),
    };
    let user: Option<Uuid> = sqlx::query_scalar("select id from users where lower(email) = lower($1) order by created_at limit 1")
        .bind(b.email.trim())
        .fetch_optional(&state.db)
        .await?;
    let Some(user_id) = user else {
        return Err(AppError::not_found("an account with that email (ask them to sign in to Kwil once, then add them)"));
    };
    sqlx::query("insert into memberships (org_id, user_id, role) values ($1, $2, $3) on conflict (org_id, user_id) do update set role = excluded.role")
        .bind(ctx.org_id)
        .bind(user_id)
        .bind(role)
        .execute(&state.db)
        .await?;
    Ok(Json(json!({ "user_id": user_id, "role": role })))
}

pub async fn remove_member(State(state): State<AppState>, ctx: Ctx, Path(user_id): Path<Uuid>) -> AppResult<Json<Value>> {
    ctx.require_owner()?;
    let (owners, target_is_owner): (i64, bool) = sqlx::query_as(
        "select (select count(*) from memberships where org_id = $1 and role = 'owner'),
                coalesce((select role = 'owner' from memberships where org_id = $1 and user_id = $2), false)",
    )
    .bind(ctx.org_id)
    .bind(user_id)
    .fetch_one(&state.db)
    .await?;
    if target_is_owner && owners <= 1 {
        return Err(AppError::conflict("an organization needs at least one owner"));
    }
    let n = sqlx::query("delete from memberships where org_id = $1 and user_id = $2").bind(ctx.org_id).bind(user_id).execute(&state.db).await?.rows_affected();
    if n == 0 {
        return Err(AppError::not_found("member"));
    }
    Ok(Json(json!({ "removed": true })))
}
