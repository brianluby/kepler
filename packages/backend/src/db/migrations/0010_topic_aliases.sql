-- Topic governance (issue #28): the names a topic used to have. A rename keeps the old name and a
-- merge keeps the source's names here, so an agent that uses an old name still reaches the same
-- topic, with or without the search model. Like 0009, safe to run twice.
create table if not exists topic_alias (
  topic_id text not null references topic(id) on delete cascade,
  name text not null,
  folded text not null,
  primary key (topic_id, folded)
);

-- A memory saved without a vector (the app never loads the search model, or it isn't installed)
-- is judged by meaning once, when embed_memory has made its vector. Moving it to another project
-- drops the mark: the belt of its new project is where it stays.
create table if not exists topic_pending (
  memory_id text primary key references memory(id) on delete cascade,
  actor text not null
);
create trigger if not exists topic_pending_moved after update of project_id on memory
when old.project_id is not new.project_id begin
  delete from topic_pending where memory_id = new.id;
end;
