-- Topic governance (issue #28): the names a topic used to have. A rename keeps the old name and a
-- merge keeps the source's names here, so an agent that uses an old name still reaches the same
-- topic, with or without the search model. Like 0009, safe to run twice.
create table if not exists topic_alias (
  topic_id text not null references topic(id) on delete cascade,
  name text not null,
  folded text not null,
  primary key (topic_id, folded)
);
