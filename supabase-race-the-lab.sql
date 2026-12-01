-- Race the Lab (Ames 2026-11-30): 18 ganglion cell layer cells on Retina for
-- players to complete before the Princeton Tracers get them on Wednesday Dec 2.
-- Adds them to the Cell Library as cell tasks with quest_category 'Race the
-- Lab'; the Race the Lab card reads these rows. Safe to run twice: a cell
-- already in the list is left alone.
INSERT INTO public.proofreading_tasks
  (segment_id, dataset, nucleus_coords, status, priority, kind, quest_category, claim_point_x, claim_point_y, claim_point_z, notes)
SELECT v.segment_id, 'stroeh_mouse_retina', v.soma, 'pending', 100, 'cell', 'Race the Lab', v.x, v.y, v.z, v.note
FROM (VALUES
  ('720575940543939803', '36307, 50527, 532', 36307, 50527, 532, 'Listed as 720575940543939803'),
  ('720575940547561989', '35025, 11985, 1328', 35025, 11985, 1328, 'Listed as 720575940547561989'),
  ('720575940551273184', '8534, 29968, 992', 8534, 29968, 992, 'Listed as 720575940551273184'),
  ('720575940555194588', '18039, 34973, 399', 18039, 34973, 399, 'Listed as 720575940555194588'),
  ('720575940555284031', '17349, 19743, 1125', 17349, 19743, 1125, 'Listed as 720575940555284031'),
  ('720575940556223824', '44743, 62772, 433', 44743, 62772, 433, 'Listed as 720575940556223824'),
  ('720575940557402717', '20894, 16268, 1109', 20894, 16268, 1109, 'Listed as 720575940557402717'),
  ('720575940564814524', '43788, 63690, 494', 43788, 63690, 494, 'Listed as 720575940564814524'),
  ('720575940579089429', '44241, 61153, 444', 44241, 61153, 444, 'Listed as 720575940565178556'),
  ('720575940566257299', '7909, 29890, 971', 7909, 29890, 971, 'Listed as 720575940566257299'),
  ('720575940566297602', '8617, 64105, 1355', 8617, 64105, 1355, 'Listed as 720575940566297602'),
  ('720575940568889887', '36517, 13213, 1183', 36517, 13213, 1183, 'Listed as 720575940568889887'),
  ('720575940557412911', '20747, 19132, 864', 20747, 19132, 864, 'Listed as 720575940568957205'),
  ('720575940573402521', '32941, 36074, 308', 32941, 36074, 308, 'Listed as 720575940573402521'),
  ('720575940573817336', '44291, 9215, 1536', 44291, 9215, 1536, 'Listed as 720575940573817336'),
  ('720575940574745689', '31387, 14452, 1025', 31387, 14452, 1025, 'Listed as 720575940574745689'),
  ('720575940577376060', '17269, 20699, 1003', 17269, 20699, 1003, 'Listed as 720575940577376060'),
  ('720575940584485629', '28946, 14650, 1087', 28946, 14650, 1087, 'Listed as 720575940584485629')
) AS v(segment_id, soma, x, y, z, note)
WHERE NOT EXISTS (
  SELECT 1 FROM public.proofreading_tasks t
  WHERE t.dataset = 'stroeh_mouse_retina' AND t.segment_id = v.segment_id
);
