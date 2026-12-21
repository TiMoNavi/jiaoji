-- Values are supplied by psql, keeping the CSS in a reviewable source file.
INSERT INTO application_sign_in_experiences (
  tenant_id,
  application_id,
  color,
  branding,
  custom_css,
  terms_of_use_url,
  privacy_policy_url,
  display_name
) VALUES (
  'default',
  'gpxy0rt44y7cmlcyvxg95',
  '{"primaryColor":"#5b3df5","darkPrimaryColor":"#8768f8","isDarkModeEnabled":false}'::jsonb,
  '{"logoUrl":"https://intersectioncommunity.bohack.cn/brand.svg","darkLogoUrl":"https://intersectioncommunity.bohack.cn/brand.svg"}'::jsonb,
  :'custom_css',
  'https://intersectioncommunity.bohack.cn/terms',
  'https://intersectioncommunity.bohack.cn/privacy',
  '交集'
)
ON CONFLICT (tenant_id, application_id) DO UPDATE SET
  color = EXCLUDED.color,
  branding = EXCLUDED.branding,
  custom_css = EXCLUDED.custom_css,
  terms_of_use_url = EXCLUDED.terms_of_use_url,
  privacy_policy_url = EXCLUDED.privacy_policy_url,
  display_name = EXCLUDED.display_name;

-- The visual is custom content so the live Logto layout can use the same Hero cards as the home page.
UPDATE sign_in_experiences
SET custom_content = :'custom_content'::jsonb
WHERE tenant_id = 'default' AND id = 'default';

-- Direct links without a live Logto interaction return to the real app entry.
UPDATE sign_in_experiences
SET unknown_session_redirect_url = 'https://intersectioncommunity.bohack.cn/login?return_to=%2Fgo'
WHERE tenant_id = 'default' AND id = 'default';
