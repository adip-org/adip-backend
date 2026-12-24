// Must be imported before AiAssessmentModule in e2e tests so configModule() sees test env vars.
export const CROP_TOKEN = 'crop-reporting-test-token-123456';
export const REVIEW_TOKEN = 'expert-review-test-token-123456';

process.env.AI_DATABASE_URL ??= 'postgres://unused:unused@127.0.0.1:5432/adip';
process.env.INTERNAL_SERVICE_CREDENTIALS ??= `crop-reporting:${CROP_TOKEN},expert-review:${REVIEW_TOKEN}`;
process.env.AI_PROVIDER ??= 'fake';
