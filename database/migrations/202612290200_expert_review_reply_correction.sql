-- expert-review: E03 correction of the preliminary AI assessment (CR-009).
-- The worker may record, with the reply, whether the AI label was correct
-- and the corrected label the farmer sees. correction_note is internal to
-- the project team and is never projected to the case or the farmer.
-- Existing replies keep NULLs (no correction recorded).

ALTER TABLE expert_review.replies
  ADD COLUMN correction_verdict TEXT
    CHECK (correction_verdict IN ('correct', 'partly_correct', 'incorrect')),
  ADD COLUMN corrected_label TEXT
    CHECK (corrected_label IS NULL OR char_length(btrim(corrected_label)) BETWEEN 1 AND 200),
  ADD COLUMN correction_note TEXT
    CHECK (correction_note IS NULL OR char_length(btrim(correction_note)) BETWEEN 1 AND 2000);

-- A corrected label only makes sense with a partly/incorrect verdict.
ALTER TABLE expert_review.replies
  ADD CONSTRAINT replies_correction_label_verdict_check
  CHECK (
    (correction_verdict IN ('partly_correct', 'incorrect') AND corrected_label IS NOT NULL)
    OR (correction_verdict = 'correct' AND corrected_label IS NULL)
    OR (correction_verdict IS NULL AND corrected_label IS NULL AND correction_note IS NULL)
  );
