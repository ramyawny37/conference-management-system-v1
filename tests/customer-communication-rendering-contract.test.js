const fs=require('fs');const assert=require('assert');
const path='supabase/migrations/20261204193000_customer_communication_rendering_contract.sql';
const sql=fs.readFileSync(path,'utf8');

assert.match(sql,/COMMUNICATION_PUBLIC_FOLLOWUP_UNAVAILABLE/);
assert.match(sql,/\.\/public-registration\.html\?event=/);
assert.doesNotMatch(sql,/module=reservations&route=participants/);
assert.doesNotMatch(sql,/trackingSecret/i);

assert.match(sql,/Profile-only participant edits are not customer booking-status events/);
assert.match(sql,/old_values->>'booking_type_id'/);
assert.match(sql,/v_old_booking_type_id is not distinct from v_booking\.booking_type_id/);

assert.match(sql,/paymentAmount/);
assert.match(sql,/p_current_draft->>'paymentAmount'/);
assert.match(sql,/p_args->>'p_amount'/);
assert.match(sql,/COMMUNICATION_PAYMENT_OPERATION_AMOUNT_REQUIRED/);

const invitation=sql.slice(sql.indexOf("elsif p_source_type='event_invitation'"),sql.indexOf("elsif p_source_type in('booking'",sql.indexOf("elsif p_source_type='event_invitation'")));
for(const token of ["v_invitation_greeting:='بيك في بيتك'","'greeting',v_invitation_greeting","'eventName',v_invitation_event_name","'eventDate',v_invitation_event_details","./public-registration.html?event="]) assert.ok(invitation.includes(token),token);
assert.doesNotMatch(invitation,/paymentAmount|bookingStatus|accommodationStatus/);

assert.match(sql,/booking\.apologized/);
assert.match(sql,/payment\.updated/);
assert.doesNotMatch(sql,/notification_external_outbox/);
assert.doesNotMatch(sql,/insert into platform\.notification_channel_deliveries[\s\S]*whatsapp/i);

console.log('customer communication rendering contract: ok');
