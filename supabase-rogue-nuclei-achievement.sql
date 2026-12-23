-- The Rogue Nuclei Achievement (Ames 2026-12-20: art from Ames, "once they are
-- all completed send a site-wide celebration and award achievements").
-- This only names it: functions/lost-fragments.js awardRogueIfDone gives it to
-- everyone who sent in a nucleus when the last of the 97 is done.
-- Run after the game deploy that adds the art (it loads from raw.githubusercontent).
INSERT INTO public.special_badges (slug, name, description, image_url, thumbnail_url)
VALUES ('rogue-nuclei', 'Rogue Nuclei', '97 nuclei went rogue. You brought them in.',
        'https://raw.githubusercontent.com/seung-lab/ng-extend/eyewire-ii-community/static/images/champions/rogue-nuclei.png',
        'https://raw.githubusercontent.com/seung-lab/ng-extend/eyewire-ii-community/static/images/champions/rogue-nuclei.png')
ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name, description = EXCLUDED.description,
  image_url = EXCLUDED.image_url, thumbnail_url = EXCLUDED.thumbnail_url;
