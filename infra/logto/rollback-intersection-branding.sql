-- The intersection application had no application-level branding override before this change.
DELETE FROM application_sign_in_experiences
WHERE tenant_id = 'default'
  AND application_id = 'gpxy0rt44y7cmlcyvxg95';
