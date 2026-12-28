-- "Miriam 27" is now "Miriam27". Every nickname here was given by the site: nobody types one.
UPDATE user SET name = REPLACE(name, ' ', '') WHERE name LIKE '% %';
