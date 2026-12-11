# API and data pack

## Rules

1. Input is validated against a schema at the boundary where it enters, and what fails is
   rejected there.
2. Where the project has tenants or per-user data, every query is scoped to the caller's tenant
   and permissions, and each isolation test pairs the refused foreign row with a positive
   control: the caller's own row is returned.
3. Each migration is tested by applying it twice to a populated database: the second apply
   changes nothing and no row is lost.
4. Only where the project takes payments: each payment webhook is verified by its signature and
   each event is handled at most once.
