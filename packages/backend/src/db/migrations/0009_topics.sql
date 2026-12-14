-- Topic placement belongs to a project, or to the personal cloud (NULL).
-- Moving a memory between projects releases it into the new owner's belt.
create table if not exists topic (
  id text primary key,
  project_id text references project(id) on delete cascade,
  name text not null,
  folded text not null,
  slot integer not null check(slot >= 0),
  creator text not null
);
create unique index if not exists topic_name on topic(ifnull(project_id,''),folded);
create unique index if not exists topic_lane on topic(ifnull(project_id,''),slot);
create table if not exists topic_member (
  memory_id text primary key references memory(id) on delete cascade,
  topic_id text not null references topic(id) on delete cascade,
  actor text not null
);
create index if not exists topic_members_by_topic on topic_member(topic_id);
create table if not exists topic_undo (
  id text primary key,
  project_id text references project(id) on delete cascade,
  actor text not null,
  snapshot text not null,
  after_hash text not null
);
create trigger if not exists unfile_moved_memory after update of project_id,kind on memory
when old.project_id is not new.project_id or new.kind='session_summary' begin
  delete from topic_member where memory_id = new.id;
end;
create trigger if not exists topic_added after insert on topic begin
  insert into change_log(tbl,row_id,op) values ('topic',new.id,'insert');
end;
create trigger if not exists topic_changed after update on topic begin
  insert into change_log(tbl,row_id,op) values ('topic',new.id,'update');
end;
create trigger if not exists topic_removed after delete on topic begin
  insert into change_log(tbl,row_id,op) values ('topic',old.id,'delete');
end;
create trigger if not exists member_added after insert on topic_member begin
  insert into change_log(tbl,row_id,op) values ('topic',new.topic_id,'update');
end;
create trigger if not exists member_changed after update on topic_member begin
  insert into change_log(tbl,row_id,op) values ('topic',new.topic_id,'update');
end;
create trigger if not exists member_removed after delete on topic_member begin
  insert into change_log(tbl,row_id,op) values ('topic',old.topic_id,'update');
end;
