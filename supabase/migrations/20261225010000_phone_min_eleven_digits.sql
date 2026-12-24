-- Phone numbers must contain at least 11 digits (Egyptian mobile). NOT VALID: existing rows are untouched,
-- new rows and any row that gets updated must satisfy the rule.
ALTER TABLE reservations.participants DROP CONSTRAINT participants_phone_check;
ALTER TABLE reservations.participants ADD CONSTRAINT participants_phone_check
  CHECK (phone = btrim(phone) AND char_length(phone) <= 20 AND length(regexp_replace(phone, '\D', '', 'g')) >= 11) NOT VALID;

ALTER TABLE reservations.public_registration_request_members DROP CONSTRAINT public_registration_request_members_adult_phone_check;
ALTER TABLE reservations.public_registration_request_members ADD CONSTRAINT public_registration_request_members_adult_phone_check
  CHECK (role <> 'adult' OR (phone IS NOT NULL AND phone = btrim(phone) AND char_length(phone) <= 20 AND length(regexp_replace(phone, '\D', '', 'g')) >= 11)) NOT VALID;
