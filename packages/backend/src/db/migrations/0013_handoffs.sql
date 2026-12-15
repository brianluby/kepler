-- The current index is inexpensive to page. The append-only revisions preserve context.
create table if not exists handoff (
 id text primary key, project_id text references project(id) on delete restrict,
 title text not null, status text not null check(status in ('draft','open','in_progress','completed','archived')),
 origin text not null, created_at text not null, updated_at text not null, revision integer not null,
 parent_id text unique, successor_id text unique,
 claimant text, claimed_at text, activity_at text, claim_digest text,
 done integer not null, total integer not null, attachment_count integer not null,
 search_text text not null,
 check ((status='in_progress') = (claim_digest is not null))
);
create index if not exists handoff_scope on handoff(project_id,status,updated_at desc,id);
create index if not exists handoff_recent on handoff(status,updated_at desc,id);
create table if not exists handoff_revision (
 handoff_id text not null references handoff(id) on delete cascade, revision integer not null,
 at text not null, actor text not null, event text not null, snapshot text not null,
 primary key(handoff_id,revision)
);
create table if not exists attachment (
 id text primary key, kind text not null, filename text not null, mime text not null,
 size integer, sha256 text, created_at text not null, locator text not null
);
create table if not exists handoff_attachment (
 handoff_id text not null references handoff(id) on delete cascade,
 attachment_id text not null references attachment(id), added integer not null, removed integer,
 primary key(handoff_id,attachment_id)
);
create trigger if not exists handoff_insert after insert on handoff begin
 insert into change_log(tbl,row_id,op) values ('handoff',new.id,'insert');
end;
create trigger if not exists handoff_update after update on handoff begin
 insert into change_log(tbl,row_id,op) values ('handoff',new.id,'update');
end;
create trigger if not exists handoff_delete after delete on handoff begin
 insert into change_log(tbl,row_id,op) values ('handoff',old.id,'delete');
end;
