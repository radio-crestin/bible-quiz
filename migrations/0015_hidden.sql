-- Set while the site's owner hides this quiz: nobody but its maker finds or plays it, not even by its link. It says where the quiz stood: 'public', to go back in the public list once it is shown again, or 'other'.
ALTER TABLE quiz ADD COLUMN hidden TEXT;
