-- Separate fresh delivery: never reset a successful fixture to pending.
do $$declare claimed jsonb;delivery uuid:='a0000000-0000-4000-8000-000000000005';begin
 claimed:=platform.notification_gateway('claim_external','{"channel":"whatsapp","limit":1,"messagePurposes":["invitation.manual"]}')->0;
 perform platform.notification_gateway('mark_external',jsonb_build_object('deliveryId',delivery,'leaseToken',claimed->>'leaseToken','status','failed','errorCode','132018','providerMessageId',''));
 perform pg_temp.check_true((select status='failed' and attempt_count=1 and next_attempt_at is null from platform.notification_channel_deliveries where id=delivery),'permanent rejection counted without scheduling');
 perform pg_temp.check_true(platform.notification_gateway('claim_external','{"channel":"whatsapp","limit":1,"messagePurposes":["invitation.manual"]}')='[]','permanent failure never automatically claimed');
 update platform.notification_channel_deliveries set last_error_code='131049',attempt_count=5 where id=delivery;
 perform pg_temp.check_true((select not platform_private.communication_delivery_retry_eligible(d) from platform.notification_channel_deliveries d where id=delivery),'manual retry respects Meta cooldown');
end $$;
