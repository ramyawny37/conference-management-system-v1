-- The accessible-conference list also reports the manage-level capability of the sections that
-- still lacked one, so the application can show those sections read-only instead of offering edits
-- the server will refuse.
do $patch$
declare v_def text; v_anchor text:=$m$('conference.cards.manage','brandingManage')$m$;
begin
 v_def:=pg_get_functiondef('public.list_accessible_conferences(uuid)'::regprocedure);
 if position(v_anchor in v_def)=0 then raise exception 'ACCESSIBLE_CONFERENCES_FUNCTION_DRIFT'; end if;
 execute replace(v_def,v_anchor,v_anchor||$m$,
        ('conference.accounts.manage','financeManage'),
        ('conference.restaurant.manage','restaurantManage'),
        ('conference.air_conditioning.manage','airConditioningManage')$m$);
end $patch$;
