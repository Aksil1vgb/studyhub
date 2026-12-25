-- Un exercice peut être tiré et corrigé par un calcul de StudyHub, sans modèle.
ALTER TABLE learning_resource DROP CONSTRAINT learning_resource_origin_check;
ALTER TABLE learning_resource ADD CONSTRAINT learning_resource_origin_check
    CHECK (origin IN ('DOCUMENT', 'AI', 'COMPUTED', 'USER'));
ALTER TABLE exercise DROP CONSTRAINT exercise_guide_origin_check;
ALTER TABLE exercise ADD CONSTRAINT exercise_guide_origin_check
    CHECK (guide_origin IN ('AI', 'COMPUTED', 'USER'));
