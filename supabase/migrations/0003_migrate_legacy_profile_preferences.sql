-- Migrate profile preference flags from the prototype schema into preferences.
-- The guarded updates also make this safe for databases created from 0002 only.
do $$
begin
    if exists (
        select 1
        from information_schema.columns
        where table_schema = 'public'
          and table_name = 'profiles'
          and column_name = 'private_by_default'
    ) then
        execute $migration$
            update public.profiles
            set preferences = jsonb_set(
                coalesce(preferences, '{}'::jsonb),
                '{privateByDefault}',
                to_jsonb(private_by_default),
                true
            )
        $migration$;
    end if;

    if exists (
        select 1
        from information_schema.columns
        where table_schema = 'public'
          and table_name = 'profiles'
          and column_name = 'enforce_doi_checks'
    ) then
        execute $migration$
            update public.profiles
            set preferences = jsonb_set(
                coalesce(preferences, '{}'::jsonb),
                '{enforceDoiChecks}',
                to_jsonb(enforce_doi_checks),
                true
            )
        $migration$;
    end if;
end $$;

alter table public.profiles
    drop constraint if exists profiles_username_key,
    drop constraint if exists profiles_username_format,
    drop column if exists private_by_default,
    drop column if exists enforce_doi_checks;
