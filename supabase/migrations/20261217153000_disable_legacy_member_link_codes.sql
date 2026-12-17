-- Disable the old staff-generated code redemption path. Member linking now requires a verified email or phone OTP.
revoke execute on function public.link_member_with_code(text) from authenticated;
