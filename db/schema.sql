create table if not exists users(id uuid primary key default gen_random_uuid(), email text unique, password_hash text,
  city text not null, address text, lat float8 not null, lng float8 not null,
  diet text not null check(diet in('veg','jain','eggetarian','nonveg')), allergens text[] not null default '{}', budget int not null default 500);
create table if not exists tokens(token_hash text primary key, user_id uuid not null references users on delete cascade);
create table if not exists restaurants(id text primary key, name text, city text, cuisine text, description text,
  lat float8, lng float8, rating float8, open_hours text, is_open boolean, price_band int);
create table if not exists dishes(id text primary key, restaurant_id text references restaurants, name text, veg_type text,
  jain_friendly boolean, spice_level int, allergens text[], price int, prep_minutes int, rating float8);
create table if not exists cart_items(user_id uuid references users on delete cascade, dish_id text references dishes,
  qty int check(qty between 1 and 50), primary key(user_id,dish_id));
create table if not exists confirmations(id uuid primary key default gen_random_uuid(), user_id uuid not null references users,
  cart_hash text not null, total int not null, expires_at timestamptz not null, used_at timestamptz);
create table if not exists orders(id uuid primary key default gen_random_uuid(), user_id uuid not null references users,
  items jsonb not null, total int not null, address text, eta_minutes int, placed_at timestamptz default now(), cancelled_at timestamptz);
