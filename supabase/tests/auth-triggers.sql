-- Re-create the sign-up trigger that lives on the hosted sign-in tables (not part of the public snapshot).
CREATE TRIGGER on_auth_user_created_role AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_first_admin();
