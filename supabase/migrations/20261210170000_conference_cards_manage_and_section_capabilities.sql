-- 1) Card and branding editing gets its own permission instead of riding on lifecycle.manage.
-- 2) The accessible-conference list also reports whether the person may open reports and search,
--    so the application can hide those tabs. Reports and search are interface visibility only:
--    their data is the same data the other sections already return.

insert into platform.permissions(code,domain,description,is_system,status,allowed_scope_mode,allowed_resource_type,sensitive_mutation)
values('conference.cards.manage','conference','Conference cards and branding editing',true,'active','resource','conference',true)
on conflict (code) do nothing;

-- Keep today's behaviour: whoever could edit cards through lifecycle.manage still can.
insert into platform.role_permissions(role_id,permission_id)
select rp.role_id,(select id from platform.permissions where code='conference.cards.manage')
from platform.role_permissions rp join platform.permissions p on p.id=rp.permission_id
where p.code='conference.lifecycle.manage'
on conflict do nothing;

insert into platform.permission_grants(user_id,permission_id,scope_type,resource_type,resource_id,granted_by,metadata)
select g.user_id,(select id from platform.permissions where code='conference.cards.manage'),g.scope_type,g.resource_type,g.resource_id,g.granted_by,
 jsonb_build_object('reason','carried over from conference.lifecycle.manage when card editing was split out')
from platform.permission_grants g join platform.permissions p on p.id=g.permission_id
where p.code='conference.lifecycle.manage' and g.revoked_at is null
 and not exists(select 1 from platform.permission_grants x where x.user_id=g.user_id and x.revoked_at is null
   and x.permission_id=(select id from platform.permissions where code='conference.cards.manage')
   and x.scope_type=g.scope_type and x.resource_type is not distinct from g.resource_type and x.resource_id is not distinct from g.resource_id);

do $patch$
declare v_def text;
begin
 v_def:=pg_get_functiondef('public.mutate_conference_branding(uuid,uuid,uuid,text,bigint,jsonb)'::regprocedure);
 if position('conference.lifecycle.manage' in v_def)=0 then raise exception 'BRANDING_FUNCTION_DRIFT'; end if;
 execute replace(v_def,'conference.lifecycle.manage','conference.cards.manage');

 v_def:=pg_get_functiondef('public.list_accessible_conferences(uuid)'::regprocedure);
 if position($m$('conference.restaurant.view','restaurant')$m$ in v_def)=0 then raise exception 'ACCESSIBLE_CONFERENCES_FUNCTION_DRIFT'; end if;
 execute replace(v_def,$m$('conference.restaurant.view','restaurant')$m$,
  $m$('conference.restaurant.view','restaurant'),
        ('conference.reports.view','reports'),
        ('conference.search.view','search'),
        ('conference.cards.manage','brandingManage')$m$);
end $patch$;
