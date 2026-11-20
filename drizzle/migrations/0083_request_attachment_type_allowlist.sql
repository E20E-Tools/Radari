-- Request attachments: keep the participant check and additionally allow only safe file
-- extensions (mirrors ATTACHMENT_FORMATS in src/lib/governance.ts). HTML, SVG, scripts and
-- executables are refused. Existing files are untouched.
DROP POLICY IF EXISTS "Request participants upload attachments" ON storage.objects;
CREATE POLICY "Request participants upload attachments" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'request-attachments'
    AND public.can_access_request_path(auth.uid(), name)
    AND lower(name) ~ '\.(pdf|png|jpe?g|webp|gif|txt|csv|docx|xlsx|pptx)$'
  );