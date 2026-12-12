BEGIN;

-- Decode individual UTF-8 sequences that were read as Windows-1252 or Latin-1.
-- Working on fragments preserves valid French, Arabic, and emoji in the same field.
CREATE FUNCTION pg_temp.repair_persona_text(value text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE STRICT
AS $$
DECLARE
  windows_specials constant text := '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ';
  windows_bytes constant text := U&'\0080\0082\0083\0084\0085\0086\0087\0088\0089\008A\008B\008C\008E\0091\0092\0093\0094\0095\0096\0097\0098\0099\009A\009B\009C\009E\009F';
  continuation constant text := U&'[\0080-\00BF' || windows_specials || ']';
  pattern constant text := '([Â-ß]' || continuation || '|[à-ï]' || continuation ||
    '{2}|[ð-ô]' || continuation || '{3})';
  result text := value;
  previous text;
  fragment text;
  bytes text;
  byte_count integer;
  codepoint integer;
BEGIN
  LOOP
    previous := result;
    FOR fragment IN SELECT DISTINCT parts[1] FROM regexp_matches(previous COLLATE "C", pattern, 'g') AS parts LOOP
      bytes := translate(fragment, windows_specials, windows_bytes);
      byte_count := char_length(bytes);
      codepoint := ascii(left(bytes, 1)) & (127 >> byte_count);
      FOR i IN 2..byte_count LOOP
        codepoint := (codepoint << 6) | (ascii(substr(bytes, i, 1)) & 63);
      END LOOP;

      -- Reject overlong encodings, surrogates, and values beyond Unicode.
      IF codepoint >= (CASE byte_count WHEN 2 THEN 128 WHEN 3 THEN 2048 ELSE 65536 END)
        AND codepoint NOT BETWEEN 55296 AND 57343 AND codepoint <= 1114111 THEN
        result := replace(result, fragment, chr(codepoint));
      END IF;
    END LOOP;
    EXIT WHEN result = previous;
  END LOOP;
  RETURN result;
END;
$$;

-- The seed marker may already exist. Repair in place to retain IDs, board positions,
-- primary selection, user edits, and prediction history.
UPDATE public.customer_personas
SET (name, who, goals, barriers, inclusive, lifestyle) = (
  SELECT pg_temp.repair_persona_text(name), pg_temp.repair_persona_text(who),
    pg_temp.repair_persona_text(goals), pg_temp.repair_persona_text(barriers),
    pg_temp.repair_persona_text(inclusive::text)::jsonb,
    pg_temp.repair_persona_text(lifestyle::text)::jsonb
)
WHERE ROW(name, who, goals, barriers, inclusive::text, lifestyle::text) IS DISTINCT FROM ROW(
  pg_temp.repair_persona_text(name), pg_temp.repair_persona_text(who),
  pg_temp.repair_persona_text(goals), pg_temp.repair_persona_text(barriers),
  pg_temp.repair_persona_text(inclusive::text), pg_temp.repair_persona_text(lifestyle::text)
);

UPDATE public.customer_persona_board_items
SET title = pg_temp.repair_persona_text(title), body = pg_temp.repair_persona_text(body)
WHERE ROW(title, body) IS DISTINCT FROM ROW(pg_temp.repair_persona_text(title), pg_temp.repair_persona_text(body));

UPDATE public.customer_persona_routines
SET title = pg_temp.repair_persona_text(title),
    bullets = ARRAY(SELECT pg_temp.repair_persona_text(bullet) FROM unnest(bullets) WITH ORDINALITY AS entry(bullet, ordinal) ORDER BY ordinal)
WHERE title IS DISTINCT FROM pg_temp.repair_persona_text(title)
   OR EXISTS (SELECT 1 FROM unnest(bullets) AS entry(bullet) WHERE bullet IS DISTINCT FROM pg_temp.repair_persona_text(bullet));

UPDATE public.customer_persona_predictions
SET question = pg_temp.repair_persona_text(question), hypothesis = pg_temp.repair_persona_text(hypothesis),
    rationale = pg_temp.repair_persona_text(rationale), test = pg_temp.repair_persona_text(test)
WHERE ROW(question, hypothesis, rationale, test) IS DISTINCT FROM ROW(
  pg_temp.repair_persona_text(question), pg_temp.repair_persona_text(hypothesis),
  pg_temp.repair_persona_text(rationale), pg_temp.repair_persona_text(test)
);

UPDATE public.customer_persona_remarks
SET remark = pg_temp.repair_persona_text(remark)
WHERE remark IS DISTINCT FROM pg_temp.repair_persona_text(remark);

DROP FUNCTION pg_temp.repair_persona_text(text);

COMMIT;
