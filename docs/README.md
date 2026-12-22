# Nightfire documentation

The entry point to Nightfire's docs. Start with the vision; the knowledge
index names the one file that owns each topic.

- Why Nightfire exists and what it is not: [knowledge/vision.md](knowledge/vision.md)
- Repository shape, ownership and invariants: [knowledge/architecture.md](knowledge/architecture.md)
- Durable rules and interfaces: [knowledge/contracts/](knowledge/contracts/README.md)
- Block vocabulary and published schemas: [knowledge/domain/](knowledge/domain/README.md)
- The 1.0 format, being built in stages: [knowledge/domain/content-format.md](knowledge/domain/content-format.md)
- Everything, by topic: [knowledge/README.md](knowledge/README.md)
- Wire fixtures: [v2](../fixtures/wire/v2/README.md) for 1.0, [v1](../fixtures/wire/v1/README.md) for 0.x
- Dependency provenance: [PROVENANCE.md](../PROVENANCE.md)

The plan is in Nucleus: its lanes, their documents and their order.

`0.7.8` is published on npm and tagged `v0.7.8`; the Rust crate `nightfire` is
tag-only at the same tag. Consumers repin from tags, so nothing on `main`
reaches them until a release.
