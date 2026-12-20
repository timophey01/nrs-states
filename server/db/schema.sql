CREATE TABLE IF NOT EXISTS states (
  id          integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name        text    NOT NULL UNIQUE CHECK (length(name) BETWEEN 1 AND 100),
  population  integer NOT NULL CHECK (population >= 0)
);

CREATE TABLE IF NOT EXISTS counties (
  id          integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  state_id    integer NOT NULL REFERENCES states(id) ON DELETE CASCADE,
  position    integer NOT NULL CHECK (position >= 0),
  name        text    NOT NULL CHECK (length(name) BETWEEN 1 AND 200),
  population  integer NOT NULL CHECK (population >= 0),
  UNIQUE (state_id, name),
  UNIQUE (state_id, position)
);
