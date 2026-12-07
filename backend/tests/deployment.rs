//! The single-service deployment: Supabase sign-in with Kwil's own organizations, blogs
//! under `/b/<site>`, a dedicated database schema, files in the database, and CORS.

mod common;

use axum::body::Body;
use axum::http::{Request, StatusCode};
use chrono::{Duration, Utc};
use common::*;
use http_body_util::BodyExt;
use serde_json::{json, Value};
use std::sync::Arc;
use tower::ServiceExt;

const ISSUER: &str = "https://proj.supabase.co/auth/v1";

fn supabase_token(claims: Value) -> String {
    let pem = std::fs::read("tests/fixtures/test_ec.pem").unwrap();
    let key = jsonwebtoken::EncodingKey::from_ec_pem(&pem).unwrap();
    let mut header = jsonwebtoken::Header::new(jsonwebtoken::Algorithm::ES256);
    header.kid = Some("test-ec".into());
    jsonwebtoken::encode(&header, &claims, &key).unwrap()
}

fn user_token(sub: &str, email: &str) -> String {
    supabase_token(json!({
        "sub": sub, "email": email, "role": "authenticated", "aud": "authenticated", "iss": ISSUER,
        "exp": (Utc::now() + Duration::hours(1)).timestamp(), "user_metadata": {},
    }))
}

async fn supabase_app() -> TestApp {
    let jwks: jsonwebtoken::jwk::JwkSet = serde_json::from_str(&std::fs::read_to_string("tests/fixtures/test_ec_jwks.json").unwrap()).unwrap();
    let auth = kwil::auth::SupabaseAuth::new(kwil::auth::KeySource::Static(jwks), ISSUER.into());
    TestApp::with_auth(Arc::new(auth)).await
}

async fn call(app: &TestApp, token: &str, org: Option<&str>, method: &str, path: &str, body: Option<Value>) -> (StatusCode, Value) {
    let mut req = Request::builder().method(method).uri(path).header("authorization", format!("Bearer {token}"));
    if let Some(org) = org {
        req = req.header("x-kwil-org", org);
    }
    let body = match body {
        Some(b) => {
            req = req.header("content-type", "application/json");
            Body::from(b.to_string())
        }
        None => Body::empty(),
    };
    let (status, text) = app.raw(req.body(body).unwrap()).await;
    (status, serde_json::from_str(&text).unwrap_or(Value::String(text)))
}

#[tokio::test]
async fn supabase_tokens_are_verified() {
    let app = supabase_app().await;
    let (status, me) = call(&app, &user_token("u1", "ana@acme.test"), None, "GET", "/api/me", None).await;
    assert_eq!(status, StatusCode::OK, "{me}");
    assert_eq!(me["email"], "ana@acme.test");

    let exp = (Utc::now() + Duration::hours(1)).timestamp();
    let bad = [
        json!({ "sub": "u1", "role": "authenticated", "aud": "authenticated", "iss": ISSUER, "exp": exp - 7200 }),
        json!({ "sub": "u1", "role": "authenticated", "aud": "authenticated", "iss": "https://other.supabase.co/auth/v1", "exp": exp }),
        json!({ "sub": "u1", "role": "authenticated", "aud": "other", "iss": ISSUER, "exp": exp }),
        json!({ "sub": "u1", "role": "anon", "aud": "authenticated", "iss": ISSUER, "exp": exp }),
        json!({ "sub": "u1", "role": "authenticated", "aud": "authenticated", "iss": ISSUER, "exp": exp, "is_anonymous": true }),
    ];
    for claims in bad {
        let (status, _) = call(&app, &supabase_token(claims.clone()), None, "GET", "/api/me", None).await;
        assert_eq!(status, StatusCode::UNAUTHORIZED, "{claims}");
    }
    let req = Request::builder().uri("/api/me").header("x-dev-user", "dev-user").body(Body::empty()).unwrap();
    assert_eq!(app.raw(req).await.0, StatusCode::UNAUTHORIZED, "development headers mean nothing");
}

#[tokio::test]
async fn a_new_user_gets_their_own_organization_and_owners_manage_members() {
    let app = supabase_app().await;
    let ana = user_token("u-ana", "ana@acme.test");
    let ben = user_token("u-ben", "ben@acme.test");

    let (_, me) = call(&app, &ana, None, "GET", "/api/me", None).await;
    assert_eq!(me["role"], "owner");
    assert_eq!(me["org_name"], "ana's workspace");
    let ana_org = me["org_id"].as_str().unwrap().to_string();
    // Signing in again reuses it.
    let (_, again) = call(&app, &ana, None, "GET", "/api/me", None).await;
    assert_eq!(again["org_id"], me["org_id"]);
    assert_eq!(again["orgs"].as_array().unwrap().len(), 1);

    let (status, site) = call(&app, &ana, None, "POST", "/api/sites", Some(json!({ "name": "Acme" }))).await;
    assert_eq!(status, StatusCode::OK, "{site}");
    call(&app, &ana, None, "PATCH", "/api/org", Some(json!({ "name": "Acme Agency" }))).await;

    // Ben can't be added before he has signed in, and can't see Ana's sites.
    let (status, _) = call(&app, &ana, None, "POST", "/api/org/members", Some(json!({ "email": "ben@acme.test" }))).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    let (_, ben_sites) = call(&app, &ben, None, "GET", "/api/sites", None).await;
    assert_eq!(ben_sites["sites"].as_array().unwrap().len(), 0);
    let (status, _) = call(&app, &ben, Some(&ana_org), "GET", "/api/sites", None).await;
    assert_eq!(status, StatusCode::OK);
    let (_, still_own) = call(&app, &ben, Some(&ana_org), "GET", "/api/me", None).await;
    assert_ne!(still_own["org_id"], json!(ana_org), "naming an organization you aren't in changes nothing");

    // Once added, Ben can switch into Ana's organization as a member.
    let (status, _) = call(&app, &ana, None, "POST", "/api/org/members", Some(json!({ "email": "Ben@Acme.test" }))).await;
    assert_eq!(status, StatusCode::OK);
    let (_, ben_me) = call(&app, &ben, Some(&ana_org), "GET", "/api/me", None).await;
    assert_eq!(ben_me["org_name"], "Acme Agency");
    assert_eq!(ben_me["role"], "member");
    assert_eq!(ben_me["orgs"].as_array().unwrap().len(), 2);
    let (_, sites) = call(&app, &ben, Some(&ana_org), "GET", "/api/sites", None).await;
    assert_eq!(sites["sites"].as_array().unwrap().len(), 1);
    let (status, _) = call(&app, &ben, Some(&ana_org), "POST", "/api/org/members", Some(json!({ "email": "ana@acme.test" }))).await;
    assert_eq!(status, StatusCode::FORBIDDEN, "members can't manage members");

    // The last owner can't be removed; Ben can.
    let (_, org) = call(&app, &ana, None, "GET", "/api/org", None).await;
    let members = org["members"].as_array().unwrap();
    assert_eq!(members.len(), 2);
    let ana_id = members.iter().find(|m| m["you"] == true).unwrap()["user_id"].as_str().unwrap().to_string();
    let ben_id = members.iter().find(|m| m["you"] == false).unwrap()["user_id"].as_str().unwrap().to_string();
    let (status, _) = call(&app, &ana, None, "DELETE", &format!("/api/org/members/{ana_id}"), None).await;
    assert_eq!(status, StatusCode::CONFLICT);
    let (status, _) = call(&app, &ana, None, "DELETE", &format!("/api/org/members/{ben_id}"), None).await;
    assert_eq!(status, StatusCode::OK);
    let (_, ben_after) = call(&app, &ben, Some(&ana_org), "GET", "/api/sites", None).await;
    assert_eq!(ben_after["sites"].as_array().unwrap().len(), 0);
}

#[tokio::test]
async fn blogs_can_be_served_under_a_path_on_the_servers_own_address() {
    let app = TestApp::new().await;
    let mut config = (*app.state.config).clone();
    config.blog_mode = "path".into();
    let mut state = app.state.clone();
    state.config = Arc::new(config);
    let api = kwil::api::router(state.clone()).fallback_service(kwil::blog::path_router(state.clone()));
    let path_app = TestApp { api: api.clone(), blog: kwil::blog::path_router(state.clone()), state, ..app };

    let site_id = site_with_topics(&path_app).await;
    let site = path_app.get(&format!("/api/sites/{site_id}")).await;
    assert_eq!(site["blog_url"], "https://api.test/b/ledgerly");
    let (_, post) = first_draft(&path_app, &site_id).await;
    path_app.post(&format!("/api/posts/{}/approve", post["id"].as_str().unwrap()), json!({ "publish_at": path_app.clock_now().to_rfc3339() })).await;
    path_app.run_jobs().await;
    let detail = path_app.get(&format!("/api/posts/{}", post["id"].as_str().unwrap())).await;
    let slug = detail["post"]["slug"].as_str().unwrap();
    assert_eq!(detail["public_url"], json!(format!("https://api.test/b/ledgerly/{slug}")));

    let get = |path: String| {
        let api = api.clone();
        async move {
            let resp = api.oneshot(Request::builder().uri(path).body(Body::empty()).unwrap()).await.unwrap();
            let status = resp.status();
            (status, String::from_utf8_lossy(&resp.into_body().collect().await.unwrap().to_bytes()).to_string())
        }
    };
    let (status, home) = get("/b/ledgerly".into()).await;
    assert_eq!(status, StatusCode::OK);
    assert!(home.contains(&format!("href=\"/b/ledgerly/{slug}\"")), "links stay under the prefix");
    assert!(home.contains("rel=\"canonical\" href=\"https://api.test/b/ledgerly/\""));
    assert_eq!(get("/b/ledgerly/".into()).await.0, StatusCode::OK, "the home link has a trailing slash");
    assert_eq!(get("/b/ledgerly/?page=2".into()).await.0, StatusCode::OK);
    let (status, page) = get(format!("/b/ledgerly/{slug}")).await;
    assert_eq!(status, StatusCode::OK);
    assert!(page.contains(&format!("rel=\"canonical\" href=\"https://api.test/b/ledgerly/{slug}\"")));
    assert!(page.contains("href=\"/b/ledgerly/\"") && !page.contains("[[E"));
    let (_, sitemap) = get("/b/ledgerly/sitemap.xml".into()).await;
    assert!(sitemap.contains(&format!("<loc>https://api.test/b/ledgerly/{slug}</loc>")));
    let (status, md) = get(format!("/b/ledgerly/{slug}.md")).await;
    assert_eq!(status, StatusCode::OK);
    assert!(md.starts_with("# "));
    assert_eq!(get("/b/nobody".into()).await.0, StatusCode::NOT_FOUND);
    assert_eq!(get("/b/ledgerly/no-such-post".into()).await.0, StatusCode::NOT_FOUND);
    assert_eq!(get("/healthz".into()).await.0, StatusCode::OK, "the API still answers on the same address");
    assert!(path_app.cdn.purged.lock().unwrap().contains(&format!("https://api.test/b/ledgerly/{slug}")));
}

#[tokio::test]
async fn a_site_header_from_a_client_cannot_pick_the_blog_on_host_based_serving() {
    let app = TestApp::new().await;
    onboarded_site(&app).await;
    let req = Request::builder().uri("/").header("host", "unknown.blog.test").header("x-kwil-path-site", "ledgerly").body(Body::empty()).unwrap();
    let resp = app.blog.clone().oneshot(req).await.unwrap();
    assert_eq!(resp.status(), StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn tables_live_in_their_own_schema_and_files_in_the_database() {
    let admin = std::env::var("TEST_DATABASE_URL").unwrap_or_else(|_| "postgres://postgres@localhost:5432/postgres".into());
    let name = format!("kwil_test_{}", uuid::Uuid::new_v4().simple());
    let pool = sqlx::PgPool::connect(&admin).await.unwrap();
    sqlx::query(sqlx::AssertSqlSafe(format!("create database {name}"))).execute(&pool).await.unwrap();
    let url = format!("{}/{}", &admin[..admin.rfind('/').unwrap()], name);
    let db = kwil::state::connect(&url, Some("kwil"), 3).await.unwrap();
    let in_public: i64 = sqlx::query_scalar("select count(*) from information_schema.tables where table_schema = 'public'").fetch_one(&db).await.unwrap();
    let in_kwil: i64 = sqlx::query_scalar("select count(*) from information_schema.tables where table_schema = 'kwil'").fetch_one(&db).await.unwrap();
    assert_eq!(in_public, 0, "nothing lands in the schema Supabase exposes");
    assert!(in_kwil > 20);
    // Connecting again is a no-op.
    kwil::state::connect(&url, Some("kwil"), 3).await.unwrap();

    use kwil::services::Storage;
    let storage = kwil::services::DbStorage { db: db.clone() };
    storage.put("a/b.txt", b"hello".to_vec(), "text/plain").await.unwrap();
    storage.put("a/b.txt", b"hello again".to_vec(), "text/plain").await.unwrap();
    assert_eq!(storage.get("a/b.txt").await.unwrap(), b"hello again");
    assert!(storage.get("missing").await.is_err());
}

#[tokio::test]
async fn cors_allows_listed_origins_and_preview_suffixes_only() {
    let app = TestApp::new().await;
    let mut config = (*app.state.config).clone();
    config.cors_origin = "https://kwil.vercel.app, *-louijoses-projects.vercel.app".into();
    let mut state = app.state.clone();
    state.config = Arc::new(config);
    let api = kwil::api::router(state);
    let allowed = |origin: &'static str| {
        let api = api.clone();
        async move {
            let req = Request::builder().method("OPTIONS").uri("/api/me").header("origin", origin).header("access-control-request-method", "GET").body(Body::empty()).unwrap();
            api.oneshot(req).await.unwrap().headers().get("access-control-allow-origin").map(|v| v.to_str().unwrap().to_string())
        }
    };
    assert_eq!(allowed("https://kwil.vercel.app").await.as_deref(), Some("https://kwil.vercel.app"));
    assert_eq!(allowed("https://kwil-git-x-louijoses-projects.vercel.app").await.as_deref(), Some("https://kwil-git-x-louijoses-projects.vercel.app"));
    assert_eq!(allowed("https://evil.example").await, None);
    assert_eq!(allowed("http://x-louijoses-projects.vercel.app").await, None);
}
