-- 0010 is identical to the topic alias migration in #33. No topic membership is required.
create table if not exists conflict_review (
  id text primary key,
  a text not null references memory(id) on delete cascade,
  b text not null references memory(id) on delete cascade,
  av integer not null, bv integer not null,
  model text not null, score real not null, similarity real not null,
  strong integer not null,
  state text not null default 'possible',
  created text not null,
  check (a < b)
);
create unique index if not exists pending_pair on conflict_review(a,b,av,bv)
  where state in ('possible','confirmed','context','dismissed');
create index if not exists job_queued_payload on job(kind,payload) where status='queued';
create index if not exists review_second on conflict_review(b);
create index if not exists review_state on conflict_review(state,strong);
create table if not exists conflict_action (
  id integer primary key,
  review text not null references conflict_review(id) on delete cascade,
  action text not null, caller text not null, reason text not null, at text not null
);

-- A confirmed link created by this review belongs to those two revisions only.
-- Unrelated, manually authored links are never removed here.
create trigger if not exists review_version after insert on memory_version
when not exists(select 1 from memory_version v where v.memory_id=new.memory_id and v.version=new.version-1
  and v.title=new.title and v.body=new.body and v.kind=new.kind and v.project_id is new.project_id
  and v.archived=new.archived) begin
  delete from link where kind='conflicts_with' and (from_id=new.memory_id or to_id=new.memory_id)
    and exists(select 1 from conflict_review r where r.a=from_id and r.b=to_id and r.state='confirmed');
  update conflict_review set state='stale' where (a=new.memory_id or b=new.memory_id)
    and state in ('possible','confirmed');
  update job set priority=4 where kind='check_conflicts' and status='queued' and payload=json_object('memoryId',new.memory_id);
  insert into job(kind,payload,status,priority,run_after,created_at,updated_at)
    select 'check_conflicts',json_object('memoryId',new.memory_id),'queued',4,new.created_at,new.created_at,new.created_at
    where new.archived=0 and new.kind!='session_summary'
      and not exists(select 1 from job where kind='check_conflicts' and status='queued' and payload=json_object('memoryId',new.memory_id)) and
      exists(select 1 from meta where key='conflict_model' and value!='off');
end;

-- If a replacement is removed, its predecessor can be compared again.
create trigger if not exists review_unlink after delete on link when old.kind='supersedes' begin
  insert into job(kind,payload,status,priority,run_after,created_at,updated_at)
    select 'check_conflicts',json_object('memoryId',old.to_id),'queued',4,now,now,now
    from (select strftime('%Y-%m-%dT%H:%M:%fZ','now') as now)
    where exists(select 1 from meta where key='conflict_model' and value!='off');
end;

-- Eligibility is reversible even when neither claim text changed.
create trigger if not exists review_replacer_archived after update of archived on memory
when new.archived=1 and old.archived=0 and exists(select 1 from meta where key='conflict_model' and value!='off') begin
  insert into job(kind,payload,status,priority,run_after,created_at,updated_at)
    select 'check_conflicts',json_object('memoryId',to_id),'queued',4,new.updated_at,new.updated_at,new.updated_at
    from link where from_id=new.id and kind='supersedes';
end;
create trigger if not exists review_project after update of archived on project
when old.archived!=new.archived and exists(select 1 from meta where key='conflict_model' and value!='off') begin
  insert into job(kind,payload,status,priority,run_after,created_at,updated_at)
  select 'check_conflicts',json_object('memoryId',id),'queued',1,now,now,now
  from (select strftime('%Y-%m-%dT%H:%M:%fZ','now') as now), memory
  where archived=0 and kind!='session_summary' and
    ((new.archived=0 and project_id=new.id) or (new.archived=1 and id in
     (select l.to_id from link l join memory m on m.id=l.from_id where m.project_id=new.id and l.kind='supersedes')));
end;
