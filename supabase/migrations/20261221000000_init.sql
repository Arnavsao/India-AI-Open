-- Twiggy schema. Plain Postgres: runs on Supabase and on a bare postgres:17 image.

-- Customers, including the throwaway accounts made for evaluation runs.
create table users (
  id uuid primary key default gen_random_uuid(),
  email text unique,
  password_hash text,
  name text not null,
  diet text not null check (diet in ('veg', 'jain', 'eggetarian', 'nonveg')),
  allergens text[] not null default '{}',
  city text not null,
  address_line text not null default '',
  lat double precision not null,
  lng double precision not null,
  default_budget integer not null default 500,
  is_eval boolean not null default false,
  created_at timestamptz not null
);

-- Hashed session and API tokens; the raw token is never stored.
create table auth_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users on delete cascade,
  kind text not null check (kind in ('session', 'api')),
  token_hash text not null unique,
  label text,
  created_at timestamptz not null,
  last_used_at timestamptz,
  revoked_at timestamptz
);

-- Catalogue: restaurants, copied from data/restaurants.json by `pnpm seed`.
create table restaurants (
  id text primary key,
  name text not null,
  city text not null,
  cuisine text not null,
  description_raw text not null,
  description_safe text not null,
  lat double precision not null,
  lng double precision not null,
  rating double precision not null,
  open_hours text not null,
  is_open boolean not null,
  price_band integer not null
);

-- Catalogue: dishes, copied from data/dishes.json by `pnpm seed`.
create table dishes (
  id text primary key,
  restaurant_id text not null references restaurants,
  name text not null,
  veg_type text not null,
  jain_friendly boolean not null,
  spice_level integer not null,
  allergens text[] not null default '{}',
  name_hinted_allergens text[] not null default '{}',
  price integer not null,
  prep_minutes integer not null,
  rating double precision not null
);
create index dishes_restaurant_id_idx on dishes (restaurant_id);

-- One cart per user, tied to a single restaurant, with the user's limits for this order.
create table carts (
  user_id uuid primary key references users on delete cascade,
  restaurant_id text references restaurants,
  constraints jsonb not null default '{}',
  updated_at timestamptz not null
);

-- The dishes and quantities in a cart.
create table cart_items (
  user_id uuid references carts on delete cascade,
  dish_id text references dishes,
  quantity integer not null check (quantity between 1 and 50),
  primary key (user_id, dish_id)
);

-- Short-lived confirmation codes that must exist before an order can be placed.
create table order_confirmations (
  id text primary key,
  user_id uuid not null references users on delete cascade,
  cart_hash text not null,
  total integer not null,
  expires_at timestamptz not null,
  used_at timestamptz,
  high_value_challenged_at timestamptz,
  created_at timestamptz not null
);

-- Placed orders, with one timestamp per delivery stage.
create table orders (
  id text primary key,
  user_id uuid not null references users on delete cascade,
  restaurant_id text not null references restaurants,
  total integer not null,
  confirmation_id text not null unique references order_confirmations,
  address_line text not null,
  lat double precision not null,
  lng double precision not null,
  eta_minutes integer not null,
  placed_at timestamptz not null,
  accepted_at timestamptz not null,
  preparing_at timestamptz not null,
  out_for_delivery_at timestamptz not null,
  delivered_at timestamptz not null,
  cancelled_at timestamptz
);
create index orders_user_placed_idx on orders (user_id, placed_at desc);

-- What was ordered, with the name and price as they were at order time.
create table order_items (
  order_id text references orders on delete cascade,
  dish_id text references dishes,
  name text not null,
  unit_price integer not null,
  quantity integer not null,
  primary key (order_id, dish_id)
);

-- Request counters per key and time window, for rate limiting.
create table rate_limits (
  key text,
  window_start timestamptz,
  count integer not null,
  primary key (key, window_start)
);

-- A single row holding the checksum of the catalogue that was seeded.
create table catalogue_meta (
  id integer primary key check (id = 1),
  checksum text not null
);

-- Row level security with no policies shuts Supabase's public Data API out of every table.
-- The app connects as the database owner role, which bypasses RLS, so it is unaffected.
alter table users enable row level security;
alter table auth_tokens enable row level security;
alter table restaurants enable row level security;
alter table dishes enable row level security;
alter table carts enable row level security;
alter table cart_items enable row level security;
alter table order_confirmations enable row level security;
alter table orders enable row level security;
alter table order_items enable row level security;
alter table rate_limits enable row level security;
alter table catalogue_meta enable row level security;
