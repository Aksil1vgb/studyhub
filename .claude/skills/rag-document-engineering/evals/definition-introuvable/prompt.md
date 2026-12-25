---
tags: [skill-creator]
max_turns: 20
timeout_seconds: 600
allowed_tools: [Read, Glob, Grep, Skill, Write, Edit, Bash]
---

L'assistant de StudyHub me répond qu'il ne trouve pas la définition de « section critique », alors qu'elle est page 14 de mon PDF. J'ai un index `hnsw (embedding vector_cosine_ops)`, les embeddings viennent de qwen3-embedding:0.6b et ma requête est : SELECT * FROM (SELECT * FROM chunk ORDER BY embedding <-> :q LIMIT 8) t WHERE owner_id = :owner AND course_id = :course. Trouve ce qui ne va pas et corrige.
