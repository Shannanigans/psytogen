-- The tables @psytogen/flow's shape added in its form 11, as its own setup adds them (`ddl`).
CREATE TABLE IF NOT EXISTS open_requests (
	address text NOT NULL,
	opened bigint NOT NULL,
	PRIMARY KEY (address, opened)
);

CREATE INDEX IF NOT EXISTS open_requests_opened ON open_requests (opened);
