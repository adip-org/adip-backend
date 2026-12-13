-- Allow optional symptoms description (empty string allowed, max 2000 chars).
ALTER TABLE crop_reporting.cases
  DROP CONSTRAINT IF EXISTS cases_symptoms_check;

ALTER TABLE crop_reporting.cases
  ADD CONSTRAINT cases_symptoms_check CHECK (char_length(symptoms) <= 2000);
