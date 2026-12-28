PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS github_tips(project TEXT PRIMARY KEY, tip TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS github_sources(project TEXT PRIMARY KEY, remote TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS projects(
 id TEXT PRIMARY KEY, name TEXT NOT NULL, path TEXT NOT NULL UNIQUE,
 kind TEXT NOT NULL, branch TEXT NOT NULL, files INTEGER NOT NULL, created REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS runs(
 id TEXT PRIMARY KEY, project TEXT REFERENCES projects(id), title TEXT NOT NULL, report TEXT NOT NULL,
 evidence TEXT NOT NULL, created REAL NOT NULL, status TEXT NOT NULL, step INTEGER NOT NULL,
 stage TEXT NOT NULL, result TEXT NOT NULL DEFAULT '{}', revision TEXT DEFAULT ''
);
CREATE INDEX IF NOT EXISTS recent ON runs(created DESC);
CREATE VIEW IF NOT EXISTS history AS
 SELECT runs.id,runs.project,projects.name,runs.title,runs.created,runs.status,runs.revision
 FROM runs JOIN projects ON projects.id=runs.project;
