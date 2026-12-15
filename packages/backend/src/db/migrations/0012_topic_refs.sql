-- Secondary topics (issue #29). A memory has one home topic (topic_member): it decides where the
-- moon orbits, it is the evidence when Kepler files by meaning, and a move changes it. topic_ref
-- adds up to 3 secondary topics, for navigation only: the memory is listed there too, never
-- copied. The rules (docs/specs/2026-12-15-topic-secondary-references-design.md) live here, so
-- every path (save, topic_edit, merge, undo, a move between projects) keeps them:
--   1. a secondary topic needs a home: a loose memory has none, and losing the home drops them;
--   2. a secondary topic is never the home;
--   3. it belongs to the memory's own scope, and a move to another project drops it.
-- Like 0009 to 0011, safe to run twice.
create table if not exists topic_ref (
  memory_id text not null references memory(id) on delete cascade,
  topic_id text not null references topic(id) on delete cascade,
  actor text not null,
  primary key (memory_id, topic_id)
);
create index if not exists topic_refs_by_topic on topic_ref(topic_id);

-- Rules 1 and 2: a reference without a home, or to the home itself, is skipped without an error,
-- so a merge or an undo that would make one simply leaves it out.
create trigger if not exists topic_ref_needs_home before insert on topic_ref
when not exists(select 1 from topic_member where memory_id=new.memory_id)
  or exists(select 1 from topic_member where memory_id=new.memory_id and topic_id=new.topic_id) begin
  select raise(ignore);
end;
create trigger if not exists topic_ref_not_home before update of topic_id on topic_ref
when exists(select 1 from topic_member where memory_id=new.memory_id and topic_id=new.topic_id) begin
  select raise(ignore);
end;
-- Rule 3: the back end checks the scope before writing; this only guards against a mistake.
create trigger if not exists topic_ref_same_scope before insert on topic_ref
when (select project_id from topic where id=new.topic_id)
  is not (select project_id from memory where id=new.memory_id) begin
  select raise(abort, 'topic_ref scope');
end;
create trigger if not exists topic_ref_home_moved after update of topic_id on topic_member begin
  delete from topic_ref where memory_id=new.memory_id and topic_id=new.topic_id;
end;
create trigger if not exists topic_ref_home_dropped after delete on topic_member begin
  delete from topic_ref where memory_id=old.memory_id;
end;
create trigger if not exists unref_moved_memory after update of project_id,kind on memory
when old.project_id is not new.project_id or new.kind='session_summary' begin
  delete from topic_ref where memory_id = new.id;
end;

-- The renderer refreshes the space on a topic change, as for topic_member (0009).
create trigger if not exists ref_added after insert on topic_ref begin
  insert into change_log(tbl,row_id,op) values ('topic',new.topic_id,'update');
end;
create trigger if not exists ref_changed after update on topic_ref begin
  insert into change_log(tbl,row_id,op) values ('topic',old.topic_id,'update');
  insert into change_log(tbl,row_id,op) values ('topic',new.topic_id,'update');
end;
create trigger if not exists ref_removed after delete on topic_ref begin
  insert into change_log(tbl,row_id,op) values ('topic',old.topic_id,'update');
end;
