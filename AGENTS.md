<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

- Public enquiries are written only via the `submit_enquiry` security-definer RPC; anon has no table access, so private client data is never publicly readable.
- Admin access is checked with `has_role()` against `user_roles`, never via client state.
- Portfolio entries use the shared typed content model with optional asset pointers and external links; all public previews consume that model so statuses and images remain consistent.
