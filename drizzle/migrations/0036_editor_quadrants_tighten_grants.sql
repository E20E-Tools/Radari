REVOKE ALL ON public.editor_quadrants FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.editor_quadrants FROM authenticated;
GRANT SELECT ON public.editor_quadrants TO authenticated;