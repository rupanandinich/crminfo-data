# CRMInfo public-data architecture

Public-source discovery, provenance metadata, ingestion utilities, validation and sanitized coverage reporting belong here. The application remains in a separate private repository.

Pipeline (proposed): discover -> fetch permitted metadata -> normalize -> validate -> reconcile -> publish approved records through a restricted ingestion interface.

No live database connection, scheduler or automated publishing is implemented. Future jobs must respect source terms, rate limits, retries, deduplication, provenance and failure reporting. Data refreshes must not trigger application deployments.
