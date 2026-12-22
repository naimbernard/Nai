-- JFM V20.3: only leaseholders take part in polls. Tenants do not see polls, are not told about them and cannot vote.
-- Every poll, old and new, is for leaseholders only. Safe to run again.

update public.polls set audience = 'Leaseholders' where audience is distinct from 'Leaseholders';
alter table public.polls alter column audience set default 'Leaseholders';

create or replace function public.polls_leaseholders() returns trigger language plpgsql as $$
begin new.audience := 'Leaseholders'; return new; end $$;
drop trigger if exists polls_leaseholders on public.polls;
create trigger polls_leaseholders before insert or update on public.polls for each row execute function public.polls_leaseholders();

/* Same as before, except the audience is always leaseholders, so tenants are never told about a poll. */
create or replace function public.poll_create(b uuid, q text, more text, opts text[], aud text, closes date) returns public.polls
language plpgsql security definer set search_path = public as $$
declare p public.polls; o text[]; bname text;
begin
  aud := 'Leaseholders';
  if not public.can_edit_building(b) then raise exception 'Only staff on this building can add a poll.'; end if;
  select array_agg(x) into o from (select trim(x) x from unnest(opts) x where trim(x) <> '') s;
  if coalesce(array_length(o, 1), 0) < 2 or array_length(o, 1) > 6 then raise exception 'Give between 2 and 6 answers.'; end if;
  if (select count(distinct lower(x)) from unnest(o) x) <> array_length(o, 1) then raise exception 'Each answer must be different.'; end if;
  if exists (select 1 from unnest(o) x where length(x) > 80) then raise exception 'Keep each answer under 80 characters.'; end if;
  if length(trim(coalesce(q, ''))) < 5 then raise exception 'Write the question.'; end if;
  if closes is null or closes < current_date then raise exception 'Choose a closing date, today or later.'; end if;
  if closes > current_date + 90 then raise exception 'A poll can run for up to 90 days.'; end if;
  insert into public.polls (org_id, building_id, question, details, options, audience, closes_on)
  values ((select org_id from public.buildings where id = b), b, trim(q), nullif(trim(coalesce(more, '')), ''), to_jsonb(o), aud, closes) returning * into p;
  select name into bname from public.buildings where id = b;
  insert into public.notifications (org_id, to_id, body, urgent, link)
  select org_id, id, 'New poll at ' || bname || ': ' || p.question || ' Vote by ' || to_char(closes, 'DD Mon YYYY') || '.', false, '/buildings/' || b || '?tab=board'
    from public.profiles where building_id = b and role::text = 'leaseholder' and unit_id is not null;
  return p;
end $$;
