-- Whether the site's owner closed the link of this quiz: nobody else can play it by its link then, and its maker cannot open it again. Letting it into the public list forgets it.
ALTER TABLE quiz ADD COLUMN link_stopped BOOLEAN NOT NULL DEFAULT false;
