-- Uploaded source files, for deployments that keep them in the database (STORAGE=database).
create table files (
    key text primary key,
    content_type text not null default '',
    bytes bytea not null,
    created_at timestamptz not null default now()
);
