-- Whether its maker shared this quiz's link: whoever has the link may then play it, though the quiz is in no list. It stays so when the quiz becomes public, or is taken out of the public list.
ALTER TABLE quiz ADD COLUMN linked BOOLEAN NOT NULL DEFAULT false;
