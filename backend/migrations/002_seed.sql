-- Dev seed data. Passwords are bcrypt hashes you must generate (see backend/scripts/seed.js).
BEGIN;
INSERT INTO storage_site (yard_name, location) VALUES ('Alexandria Port Yard','Alexandria'),('Cairo Customs Warehouse','Cairo');
INSERT INTO government_body (body_name, contact_information) VALUES ('Egyptian Customs Authority','customs@example.gov.eg');
-- Create the first admin through backend/scripts/seed.js.
COMMIT;
