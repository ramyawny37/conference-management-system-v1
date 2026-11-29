-- Close the canonical service-sector catalog across registration approval and participant persistence.
begin;

alter table reservations.participants
  drop constraint if exists participants_service_sector_check;

alter table reservations.participants
  add constraint participants_service_sector_check
  check (service_sector in (
    'widows','widows-daughters','discipleship-primary-prep',
    'discipleship-secondary-university','worship','media',
    'servant-preparation','administration','house-of-prayer','other'
  ));

commit;
