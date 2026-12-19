-- Generated review input for the new isolated pilot D1 ONLY. Never apply to production or staging databases.

-- PILOT_MIGRATION 0000_captain_applications.sql
CREATE TABLE captain_applications (
 id TEXT PRIMARY KEY NOT NULL,
 user_id TEXT NOT NULL UNIQUE,
 phone TEXT NOT NULL UNIQUE,
 email TEXT NOT NULL,
 personal_json TEXT NOT NULL,
 vehicle_json TEXT NOT NULL,
 documents_json TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','active','rejected')),
 submitted_at TEXT NOT NULL,
 reviewed_at TEXT
);

-- PILOT_MIGRATION 0001_captain_reviews.sql
CREATE TABLE captain_reviews (
 application_id TEXT PRIMARY KEY NOT NULL REFERENCES captain_applications(id),
 reviewer_id TEXT NOT NULL,
 decision TEXT NOT NULL CHECK (decision IN ('active','rejected')),
 reason TEXT NOT NULL DEFAULT '',
 reviewed_documents_json TEXT NOT NULL,
 reviewed_at TEXT NOT NULL
);

-- PILOT_MIGRATION 0002_operations.sql
CREATE TABLE riders (id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'active', created_at TEXT NOT NULL, last_seen TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE trips (id TEXT PRIMARY KEY NOT NULL, rider_id TEXT NOT NULL REFERENCES riders(id), driver_id TEXT, status TEXT NOT NULL, pickup_json TEXT NOT NULL, destination_json TEXT NOT NULL, fare_halalas INTEGER NOT NULL DEFAULT 0, commission_bps INTEGER NOT NULL DEFAULT 0, payment_status TEXT NOT NULL DEFAULT 'demo', is_demo INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
--> statement-breakpoint
CREATE INDEX trips_rider ON trips(rider_id, created_at);
--> statement-breakpoint
CREATE INDEX trips_status ON trips(status, updated_at);
--> statement-breakpoint
CREATE TABLE captain_presence (application_id TEXT PRIMARY KEY NOT NULL REFERENCES captain_applications(id), available INTEGER NOT NULL DEFAULT 0, last_seen TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE operation_events (id TEXT PRIMARY KEY NOT NULL, source TEXT NOT NULL, action TEXT NOT NULL, actor_id TEXT NOT NULL, entity_id TEXT, details_json TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL);
--> statement-breakpoint
CREATE INDEX events_time ON operation_events(created_at);
--> statement-breakpoint
CREATE TABLE platform_settings (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL, updated_at TEXT NOT NULL, updated_by TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE support_tickets (id TEXT PRIMARY KEY NOT NULL, subject TEXT NOT NULL, description TEXT NOT NULL, category TEXT NOT NULL, reference TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'open', created_at TEXT NOT NULL, updated_at TEXT NOT NULL);

-- PILOT_MIGRATION 0003_dispatch_wallet.sql
CREATE TABLE account_controls (role TEXT NOT NULL, account_id TEXT NOT NULL, suspended INTEGER NOT NULL DEFAULT 0, reason TEXT NOT NULL, updated_by TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY(role,account_id));
--> statement-breakpoint
CREATE TABLE ride_quotes (id TEXT PRIMARY KEY NOT NULL, rider_id TEXT NOT NULL, pickup_json TEXT NOT NULL, destination_json TEXT NOT NULL, category TEXT NOT NULL, fare_halalas INTEGER NOT NULL, discount_halalas INTEGER NOT NULL DEFAULT 0, coupon TEXT, commission_bps INTEGER NOT NULL, expires_at TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE trip_commerce (trip_id TEXT PRIMARY KEY NOT NULL REFERENCES trips(id), quote_id TEXT NOT NULL UNIQUE, method TEXT NOT NULL, discount_halalas INTEGER NOT NULL DEFAULT 0, cash_due_halalas INTEGER NOT NULL DEFAULT 0, coupon TEXT);
--> statement-breakpoint
CREATE UNIQUE INDEX one_live_trip_per_rider ON trips(rider_id) WHERE is_demo=0 AND status IN ('matching','arriving','arrived','riding');
--> statement-breakpoint
CREATE UNIQUE INDEX one_trip_per_driver ON trips(driver_id) WHERE driver_id IS NOT NULL AND status IN ('arriving','arrived','riding');
--> statement-breakpoint
CREATE TABLE wallet_accounts (account_id TEXT PRIMARY KEY NOT NULL, balance_halalas INTEGER NOT NULL DEFAULT 0);
--> statement-breakpoint
CREATE TABLE wallet_entries (id TEXT PRIMARY KEY NOT NULL, transaction_id TEXT NOT NULL, account_id TEXT NOT NULL, amount_halalas INTEGER NOT NULL, enforce_funds INTEGER NOT NULL DEFAULT 0, kind TEXT NOT NULL, reference TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(transaction_id,account_id));
--> statement-breakpoint
CREATE TRIGGER wallet_funds BEFORE INSERT ON wallet_entries WHEN NEW.enforce_funds=1 AND COALESCE((SELECT balance_halalas FROM wallet_accounts WHERE account_id=NEW.account_id),0)+NEW.amount_halalas<0 BEGIN SELECT RAISE(ABORT,'INSUFFICIENT_FUNDS'); END;
--> statement-breakpoint
CREATE TRIGGER wallet_balance AFTER INSERT ON wallet_entries BEGIN INSERT INTO wallet_accounts(account_id,balance_halalas) VALUES(NEW.account_id,NEW.amount_halalas) ON CONFLICT(account_id) DO UPDATE SET balance_halalas=balance_halalas+NEW.amount_halalas; END;
--> statement-breakpoint
CREATE TABLE trip_settlements (trip_id TEXT PRIMARY KEY NOT NULL, operation TEXT NOT NULL, created_at TEXT NOT NULL);
--> statement-breakpoint
CREATE TRIGGER settlement_state BEFORE INSERT ON trip_settlements WHEN (NEW.operation='cancel' AND (SELECT status FROM trips WHERE id=NEW.trip_id) NOT IN ('matching','arriving','arrived')) OR (NEW.operation='complete' AND (SELECT status FROM trips WHERE id=NEW.trip_id)<>'riding') BEGIN SELECT RAISE(ABORT,'TRIP_STATE_CHANGED'); END;
--> statement-breakpoint
CREATE TABLE coupons (code TEXT PRIMARY KEY NOT NULL, kind TEXT NOT NULL, value INTEGER NOT NULL, max_uses INTEGER NOT NULL, active INTEGER NOT NULL DEFAULT 1, expires_at TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE coupon_redemptions (code TEXT NOT NULL REFERENCES coupons(code), rider_id TEXT NOT NULL, trip_id TEXT NOT NULL UNIQUE, PRIMARY KEY(code,rider_id));
--> statement-breakpoint
CREATE TRIGGER coupon_limit BEFORE INSERT ON coupon_redemptions WHEN NOT EXISTS(SELECT 1 FROM coupons WHERE code=NEW.code AND active=1 AND expires_at>strftime('%Y-%m-%dT%H:%M:%fZ','now')) OR (SELECT count(*) FROM coupon_redemptions WHERE code=NEW.code)>=(SELECT max_uses FROM coupons WHERE code=NEW.code) BEGIN SELECT RAISE(ABORT,'COUPON_UNAVAILABLE'); END;
--> statement-breakpoint
CREATE TABLE payout_destinations (id TEXT PRIMARY KEY NOT NULL, captain_id TEXT NOT NULL, method TEXT NOT NULL, holder_name TEXT NOT NULL, account_value TEXT NOT NULL, verified INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE withdrawal_requests (id TEXT PRIMARY KEY NOT NULL, captain_id TEXT NOT NULL, destination_id TEXT NOT NULL, destination_json TEXT NOT NULL, amount_halalas INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'pending', reason TEXT NOT NULL DEFAULT '', transfer_reference TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, reviewed_at TEXT);
--> statement-breakpoint
CREATE TABLE withdrawal_decisions (request_id TEXT PRIMARY KEY NOT NULL REFERENCES withdrawal_requests(id), decision TEXT NOT NULL, reviewer TEXT NOT NULL, created_at TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE payment_intents (id TEXT PRIMARY KEY NOT NULL, rider_id TEXT NOT NULL, quote_id TEXT, purpose TEXT NOT NULL, method TEXT NOT NULL, amount_halalas INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'pending', provider_id TEXT UNIQUE, used_trip_id TEXT UNIQUE, created_at TEXT NOT NULL);

-- PILOT_MIGRATION 0004_auth_background.sql
CREATE TABLE rider_phone_accounts (phone TEXT PRIMARY KEY NOT NULL, actor TEXT NOT NULL UNIQUE, verified_at TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE phone_challenges (id TEXT PRIMARY KEY NOT NULL, phone TEXT NOT NULL, name TEXT NOT NULL, email TEXT NOT NULL DEFAULT '', platform_actor TEXT NOT NULL DEFAULT '', ip_hash TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'pending', created_at TEXT NOT NULL, expires_at TEXT NOT NULL);
--> statement-breakpoint
CREATE INDEX phone_rate ON phone_challenges(phone,created_at);
--> statement-breakpoint
CREATE INDEX phone_ip_rate ON phone_challenges(ip_hash,created_at);
--> statement-breakpoint
CREATE TABLE rider_sessions (token_hash TEXT PRIMARY KEY NOT NULL, actor TEXT NOT NULL, phone TEXT NOT NULL, expires_at TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE push_subscriptions (endpoint_hash TEXT PRIMARY KEY NOT NULL, endpoint TEXT NOT NULL, role TEXT NOT NULL, actor_id TEXT NOT NULL, session_hash TEXT, created_at TEXT NOT NULL);
--> statement-breakpoint
CREATE INDEX push_actor ON push_subscriptions(role,actor_id);
--> statement-breakpoint
CREATE TABLE app_notifications (id TEXT PRIMARY KEY NOT NULL, role TEXT NOT NULL, actor_id TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL, url TEXT NOT NULL, created_at TEXT NOT NULL, read_at TEXT);
--> statement-breakpoint
CREATE INDEX notifications_actor ON app_notifications(role,actor_id,created_at);
--> statement-breakpoint
CREATE TABLE phone_challenge_uses (challenge_id TEXT PRIMARY KEY NOT NULL);
--> statement-breakpoint
CREATE TRIGGER otp_rate_limit BEFORE INSERT ON phone_challenges WHEN EXISTS(SELECT 1 FROM phone_challenges WHERE phone=NEW.phone AND created_at>strftime('%Y-%m-%dT%H:%M:%fZ','now','-60 seconds')) OR (SELECT count(*) FROM phone_challenges WHERE phone=NEW.phone AND created_at>strftime('%Y-%m-%dT%H:%M:%fZ','now','-1 hour'))>=5 OR (SELECT count(*) FROM phone_challenges WHERE ip_hash=NEW.ip_hash AND created_at>strftime('%Y-%m-%dT%H:%M:%fZ','now','-1 hour'))>=20 BEGIN SELECT RAISE(ABORT,'RATE_LIMIT'); END;

-- PILOT_MIGRATION 0005_road_routing.sql
ALTER TABLE ride_quotes ADD COLUMN route_json TEXT;
--> statement-breakpoint
CREATE TABLE road_route_cache(cache_key TEXT PRIMARY KEY NOT NULL,route_json TEXT NOT NULL,expires_at TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE route_rate_limits(bucket TEXT PRIMARY KEY NOT NULL,n INTEGER NOT NULL);

-- PILOT_MIGRATION 0006_dispatch_accounts.sql
ALTER TABLE captain_presence ADD COLUMN latitude REAL;
--> statement-breakpoint
ALTER TABLE captain_presence ADD COLUMN longitude REAL;
--> statement-breakpoint
ALTER TABLE captain_presence ADD COLUMN accuracy REAL;
--> statement-breakpoint
ALTER TABLE captain_presence ADD COLUMN location_at TEXT;
--> statement-breakpoint
CREATE TABLE dispatch_offers(trip_id TEXT PRIMARY KEY NOT NULL,captain_id TEXT NOT NULL UNIQUE,offered_at TEXT NOT NULL,expires_at TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE dispatch_attempts(trip_id TEXT NOT NULL,captain_id TEXT NOT NULL,created_at TEXT NOT NULL,PRIMARY KEY(trip_id,captain_id));
--> statement-breakpoint
CREATE TABLE public_accounts(role TEXT NOT NULL,phone TEXT NOT NULL,actor TEXT NOT NULL UNIQUE,name TEXT NOT NULL,email TEXT NOT NULL DEFAULT '',salt TEXT NOT NULL,password_hash TEXT NOT NULL,phone_verified_at TEXT,verification_method TEXT,created_at TEXT NOT NULL,PRIMARY KEY(role,phone));
--> statement-breakpoint
CREATE TABLE public_sessions(token_hash TEXT PRIMARY KEY NOT NULL,actor TEXT NOT NULL,role TEXT NOT NULL,expires_at TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE access_rate_limits(bucket TEXT PRIMARY KEY NOT NULL,n INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE driver_payment_intents(id TEXT PRIMARY KEY NOT NULL,captain_id TEXT NOT NULL,method TEXT NOT NULL,amount_halalas INTEGER NOT NULL,status TEXT NOT NULL DEFAULT 'pending',provider_id TEXT UNIQUE,created_at TEXT NOT NULL);
--> statement-breakpoint
CREATE TRIGGER enforce_driver_accept BEFORE UPDATE OF driver_id ON trips WHEN NEW.driver_id IS NOT NULL AND NEW.driver_id IS NOT OLD.driver_id AND NEW.status='arriving' AND NEW.is_demo=0 BEGIN SELECT CASE WHEN COALESCE((SELECT balance_halalas FROM wallet_accounts WHERE account_id='captain:'||NEW.driver_id),0)<0 THEN RAISE(ABORT,'NEGATIVE_DRIVER_BALANCE') END; SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM dispatch_offers WHERE trip_id=NEW.id AND captain_id=NEW.driver_id AND expires_at>strftime('%Y-%m-%dT%H:%M:%fZ','now')) THEN RAISE(ABORT,'OFFER_EXPIRED') END; END;

-- PILOT_MIGRATION 0007_withdrawal_threshold.sql
CREATE TRIGGER withdrawal_minimum_balance BEFORE INSERT ON withdrawal_requests WHEN COALESCE((SELECT balance_halalas FROM wallet_accounts WHERE account_id='captain:' || NEW.captain_id),0)<5000 BEGIN SELECT RAISE(ABORT,'WITHDRAWAL_MINIMUM_BALANCE'); END;

-- PILOT_MIGRATION 0008_matching_identity.sql
CREATE TABLE trip_expiry_claims(trip_id TEXT PRIMARY KEY NOT NULL REFERENCES trips(id),created_at TEXT NOT NULL);
--> statement-breakpoint
CREATE TRIGGER validate_matching_expiry BEFORE INSERT ON trip_expiry_claims BEGIN SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM trips WHERE id=NEW.trip_id AND status='matching' AND is_demo=0 AND julianday(created_at)<=julianday('now','-3 minutes')) THEN RAISE(ABORT,'REQUEST_NOT_EXPIRED') END; END;
--> statement-breakpoint
CREATE TRIGGER reject_expired_accept BEFORE UPDATE OF driver_id ON trips WHEN NEW.driver_id IS NOT NULL AND NEW.driver_id IS NOT OLD.driver_id AND NEW.status='arriving' AND NEW.is_demo=0 BEGIN SELECT CASE WHEN julianday(OLD.created_at)<=julianday('now','-3 minutes') OR EXISTS(SELECT 1 FROM trip_expiry_claims WHERE trip_id=OLD.id) THEN RAISE(ABORT,'REQUEST_EXPIRED') END; END;
--> statement-breakpoint
CREATE TRIGGER unique_account_email_insert BEFORE INSERT ON public_accounts WHEN trim(NEW.email)<>'' BEGIN SELECT CASE WHEN EXISTS(SELECT 1 FROM public_accounts WHERE role=NEW.role AND lower(trim(email))=lower(trim(NEW.email))) THEN RAISE(ABORT,'ACCOUNT_EMAIL_EXISTS') END; END;
--> statement-breakpoint
CREATE TRIGGER unique_account_email_update BEFORE UPDATE OF email ON public_accounts WHEN trim(NEW.email)<>'' AND lower(trim(NEW.email))<>lower(trim(OLD.email)) BEGIN SELECT CASE WHEN EXISTS(SELECT 1 FROM public_accounts WHERE role=NEW.role AND actor<>OLD.actor AND lower(trim(email))=lower(trim(NEW.email))) THEN RAISE(ABORT,'ACCOUNT_EMAIL_EXISTS') END; END;
--> statement-breakpoint
CREATE TRIGGER unique_captain_email_insert BEFORE INSERT ON captain_applications WHEN trim(NEW.email)<>'' BEGIN SELECT CASE WHEN EXISTS(SELECT 1 FROM captain_applications WHERE lower(trim(email))=lower(trim(NEW.email))) THEN RAISE(ABORT,'CAPTAIN_EMAIL_EXISTS') END; END;

-- PILOT_MIGRATION 0009_recovery_negotiation_safety.sql
CREATE TABLE account_recovery(id TEXT PRIMARY KEY,role TEXT NOT NULL,actor TEXT,phone TEXT NOT NULL,token_hash TEXT NOT NULL UNIQUE,code_hash TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'pending',created_at TEXT NOT NULL,expires_at TEXT NOT NULL,approved_at TEXT,consumed_at TEXT);
--> statement-breakpoint
CREATE TRIGGER recovery_consume BEFORE UPDATE OF consumed_at ON account_recovery WHEN NEW.consumed_at IS NOT NULL BEGIN SELECT CASE WHEN OLD.consumed_at IS NOT NULL OR OLD.status<>'approved' OR OLD.expires_at<=strftime('%Y-%m-%dT%H:%M:%fZ','now') THEN RAISE(ABORT,'RECOVERY_EXPIRED') END; END;
--> statement-breakpoint
CREATE TABLE negotiated_quotes(quote_id TEXT PRIMARY KEY REFERENCES ride_quotes(id),minimum_halalas INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE trip_negotiations(trip_id TEXT PRIMARY KEY REFERENCES trips(id),minimum_halalas INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE fare_counters(id TEXT PRIMARY KEY,trip_id TEXT NOT NULL REFERENCES trips(id),captain_id TEXT NOT NULL,amount_halalas INTEGER NOT NULL,status TEXT NOT NULL DEFAULT 'pending',created_at TEXT NOT NULL,expires_at TEXT NOT NULL,UNIQUE(trip_id,captain_id));
--> statement-breakpoint
CREATE TRIGGER counter_accept_guard BEFORE UPDATE OF status ON fare_counters WHEN NEW.status='accepted' BEGIN SELECT CASE WHEN OLD.status<>'pending' OR OLD.expires_at<=strftime('%Y-%m-%dT%H:%M:%fZ','now') OR NOT EXISTS(SELECT 1 FROM trips t JOIN dispatch_offers o ON o.trip_id=t.id WHERE t.id=OLD.trip_id AND t.status='matching' AND t.driver_id IS NULL AND o.captain_id=OLD.captain_id AND o.expires_at>strftime('%Y-%m-%dT%H:%M:%fZ','now')) THEN RAISE(ABORT,'COUNTER_EXPIRED') END; END;
--> statement-breakpoint
CREATE TABLE trip_safety(trip_id TEXT PRIMARY KEY REFERENCES trips(id),start_pin TEXT NOT NULL,attempts INTEGER NOT NULL DEFAULT 0,last_attempt TEXT);
--> statement-breakpoint
CREATE TABLE trip_ratings(trip_id TEXT NOT NULL REFERENCES trips(id),role TEXT NOT NULL,score INTEGER NOT NULL CHECK(score BETWEEN 1 AND 5),comment TEXT NOT NULL DEFAULT '',created_at TEXT NOT NULL,PRIMARY KEY(trip_id,role));

--> statement-breakpoint
CREATE TRIGGER counter_driver_eligible BEFORE UPDATE OF status ON fare_counters WHEN NEW.status='accepted' BEGIN SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM captain_applications a JOIN captain_presence p ON p.application_id=a.id WHERE a.id=OLD.captain_id AND a.status='active' AND p.available=1 AND p.accuracy<=150 AND p.location_at>strftime('%Y-%m-%dT%H:%M:%fZ','now','-2 minutes') AND COALESCE((SELECT balance_halalas FROM wallet_accounts WHERE account_id='captain:'||a.id),0)>=0 AND NOT EXISTS(SELECT 1 FROM account_controls co WHERE co.role='captain' AND co.account_id=a.id AND co.suspended=1) AND NOT EXISTS(SELECT 1 FROM trips t WHERE t.driver_id=a.id AND t.status IN ('arriving','arrived','riding'))) THEN RAISE(ABORT,'CAPTAIN_UNAVAILABLE') END; END;

-- PILOT_MIGRATION 0010_trip_context.sql
CREATE TABLE trip_context (
 trip_id TEXT PRIMARY KEY NOT NULL REFERENCES trips(id),
 arrival_note TEXT NOT NULL DEFAULT '',
 cancel_reason TEXT,
 cancel_detail TEXT,
 cancelled_by TEXT,
 cancelled_at TEXT
);

-- PILOT_MIGRATION 0011_secure_settings_recharge.sql
CREATE TABLE account_changes(id TEXT PRIMARY KEY,role TEXT NOT NULL,actor TEXT NOT NULL,session_hash TEXT NOT NULL,kind TEXT NOT NULL,old_phone TEXT NOT NULL,new_value TEXT NOT NULL DEFAULT '',new_salt TEXT,new_hash TEXT,old_hash TEXT NOT NULL,stage TEXT NOT NULL DEFAULT 'old',mode TEXT NOT NULL DEFAULT 'manual',attempts INTEGER NOT NULL DEFAULT 0,created_at TEXT NOT NULL,expires_at TEXT NOT NULL,consumed_at TEXT);
--> statement-breakpoint
CREATE INDEX account_changes_owner ON account_changes(actor,role,created_at);
--> statement-breakpoint
CREATE TRIGGER account_change_consume BEFORE UPDATE OF consumed_at ON account_changes WHEN NEW.consumed_at IS NOT NULL BEGIN SELECT CASE WHEN OLD.consumed_at IS NOT NULL OR OLD.stage<>'approved' OR OLD.expires_at<=strftime('%Y-%m-%dT%H:%M:%fZ','now') OR NOT EXISTS(SELECT 1 FROM public_accounts a WHERE a.actor=OLD.actor AND a.role=OLD.role AND a.phone=OLD.old_phone AND a.password_hash=OLD.old_hash) THEN RAISE(ABORT,'CHANGE_EXPIRED') END; END;
--> statement-breakpoint
CREATE TABLE recharge_cards(id TEXT PRIMARY KEY,code_hash TEXT NOT NULL UNIQUE,last_four TEXT NOT NULL,amount_halalas INTEGER NOT NULL CHECK(amount_halalas BETWEEN 100 AND 100000),role TEXT NOT NULL CHECK(role IN ('rider','captain','either')),created_at TEXT NOT NULL,expires_at TEXT NOT NULL,created_by TEXT NOT NULL,redeemed_by TEXT,redeemed_at TEXT);
--> statement-breakpoint
CREATE TRIGGER recharge_once BEFORE UPDATE OF redeemed_by ON recharge_cards WHEN NEW.redeemed_by IS NOT NULL BEGIN SELECT CASE WHEN OLD.redeemed_by IS NOT NULL OR OLD.expires_at<=strftime('%Y-%m-%dT%H:%M:%fZ','now') THEN RAISE(ABORT,'RECHARGE_UNAVAILABLE') END; END;

-- PILOT_MIGRATION 0012_email_auth.sql
CREATE TABLE IF NOT EXISTS email_auth_tokens (id TEXT PRIMARY KEY, role TEXT NOT NULL, actor TEXT NOT NULL, purpose TEXT NOT NULL CHECK(purpose IN ('verify','reset')), token_hash TEXT NOT NULL UNIQUE, expires_at TEXT NOT NULL, created_at TEXT NOT NULL, consumed_at TEXT);
CREATE INDEX IF NOT EXISTS idx_email_auth_actor ON email_auth_tokens(role,actor,purpose,expires_at);
CREATE TABLE IF NOT EXISTS verified_emails (role TEXT NOT NULL, actor TEXT NOT NULL, email TEXT NOT NULL, verified_at TEXT NOT NULL, PRIMARY KEY(role,actor));

-- PILOT_MIGRATION 0013_authentica_phone_otp.sql
CREATE TABLE IF NOT EXISTS public_phone_otp (
 id TEXT PRIMARY KEY, role TEXT NOT NULL, actor TEXT NOT NULL, phone TEXT NOT NULL,
 session_hash TEXT NOT NULL, created_at TEXT NOT NULL, expires_at TEXT NOT NULL,
 attempts INTEGER NOT NULL DEFAULT 0, consumed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_public_phone_otp_actor ON public_phone_otp(role,actor,created_at);

-- PILOT_MIGRATION 0014_document_renewals.sql
CREATE TABLE document_renewals(id TEXT PRIMARY KEY,captain_id TEXT NOT NULL REFERENCES captain_applications(id),kind TEXT NOT NULL,expires_at TEXT NOT NULL,object_key TEXT NOT NULL,mime_type TEXT NOT NULL,size_bytes INTEGER NOT NULL,status TEXT NOT NULL DEFAULT 'pending',reason TEXT NOT NULL DEFAULT '',created_at TEXT NOT NULL,reviewed_at TEXT);
--> statement-breakpoint
CREATE UNIQUE INDEX one_pending_renewal ON document_renewals(captain_id,kind) WHERE status='pending';

-- PILOT_MIGRATION 0015_document_assignment_guard.sql
CREATE TRIGGER driver_document_assignment BEFORE UPDATE OF driver_id ON trips WHEN NEW.driver_id IS NOT NULL AND (OLD.driver_id IS NULL OR NEW.driver_id<>OLD.driver_id) BEGIN SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM captain_applications a WHERE a.id=NEW.driver_id AND date(json_extract(a.vehicle_json,'$.identityExpiry'))>=date('now') AND date(json_extract(a.vehicle_json,'$.licenseExpiry'))>=date('now') AND date(json_extract(a.vehicle_json,'$.registrationExpiry'))>=date('now') AND date(json_extract(a.vehicle_json,'$.insuranceExpiry'))>=date('now')) THEN RAISE(ABORT,'DRIVER_DOCUMENT_EXPIRED') END; END;

-- PILOT_MIGRATION 0016_expansion_controls.sql
CREATE TABLE admin_members(email TEXT PRIMARY KEY,role TEXT NOT NULL CHECK(role IN ('support','accountant','operations')),active INTEGER NOT NULL DEFAULT 1,created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE operating_cities(id TEXT PRIMARY KEY,name_ar TEXT NOT NULL,name_en TEXT NOT NULL,lat REAL NOT NULL,lng REAL NOT NULL,radius_km REAL NOT NULL,active INTEGER NOT NULL DEFAULT 0,base_halalas INTEGER NOT NULL DEFAULT 300,per_km_halalas INTEGER NOT NULL DEFAULT 90,per_min_halalas INTEGER NOT NULL DEFAULT 10,minimum_halalas INTEGER NOT NULL DEFAULT 1000,commission_bps INTEGER,surge_enabled INTEGER NOT NULL DEFAULT 0,surge_cap_bps INTEGER NOT NULL DEFAULT 15000,updated_at TEXT NOT NULL);
--> statement-breakpoint
INSERT INTO operating_cities VALUES('riyadh','الرياض','Riyadh',24.7136,46.6753,70,1,300,90,10,1000,NULL,0,15000,strftime('%Y-%m-%dT%H:%M:%fZ','now'));
--> statement-breakpoint
CREATE TABLE smart_pickups(id TEXT PRIMARY KEY,city_id TEXT NOT NULL REFERENCES operating_cities(id),name TEXT NOT NULL,lat REAL NOT NULL,lng REAL NOT NULL,instructions TEXT NOT NULL,active INTEGER NOT NULL DEFAULT 1,updated_at TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE quote_market(quote_id TEXT PRIMARY KEY,city_id TEXT NOT NULL,multiplier_bps INTEGER NOT NULL,demand INTEGER NOT NULL,supply INTEGER NOT NULL,created_at TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE fraud_signals(id TEXT PRIMARY KEY,captain_id TEXT NOT NULL,kind TEXT NOT NULL,details_json TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'open',created_at TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE recovery_claims(recovery_id TEXT PRIMARY KEY,created_at TEXT NOT NULL);

-- PILOT_MIGRATION 0017_referrals.sql
CREATE TABLE referral_codes(rider_id TEXT PRIMARY KEY,code TEXT NOT NULL UNIQUE,created_at TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE referral_links(invitee_id TEXT PRIMARY KEY,inviter_id TEXT NOT NULL,code TEXT NOT NULL,reward_halalas INTEGER NOT NULL,created_at TEXT NOT NULL,CHECK(invitee_id<>inviter_id));
--> statement-breakpoint
CREATE TABLE referral_rewards(invitee_id TEXT PRIMARY KEY,trip_id TEXT NOT NULL UNIQUE,amount_halalas INTEGER NOT NULL,created_at TEXT NOT NULL);

-- PILOT_MIGRATION 0018_launch_features.sql
CREATE TABLE trip_options(trip_id TEXT PRIMARY KEY REFERENCES trips(id),stops_json TEXT NOT NULL DEFAULT '[]',guest_name TEXT NOT NULL DEFAULT '',business_note TEXT NOT NULL DEFAULT '');
--> statement-breakpoint
CREATE TABLE quote_options(quote_id TEXT PRIMARY KEY REFERENCES ride_quotes(id),stops_json TEXT NOT NULL DEFAULT '[]',guest_name TEXT NOT NULL DEFAULT '',business_note TEXT NOT NULL DEFAULT '');
--> statement-breakpoint
CREATE TABLE trip_shares(id TEXT PRIMARY KEY,trip_id TEXT NOT NULL REFERENCES trips(id),owner_id TEXT NOT NULL,token_hash TEXT NOT NULL UNIQUE,expires_at TEXT NOT NULL,revoked_at TEXT,created_at TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE trusted_contacts(id TEXT PRIMARY KEY,role TEXT NOT NULL,owner_id TEXT NOT NULL,name TEXT NOT NULL,phone TEXT NOT NULL,created_at TEXT NOT NULL,UNIQUE(role,owner_id,phone));
--> statement-breakpoint
CREATE TABLE safety_incidents(id TEXT PRIMARY KEY,trip_id TEXT NOT NULL REFERENCES trips(id),role TEXT NOT NULL,owner_id TEXT NOT NULL,kind TEXT NOT NULL,description TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'open',created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE trip_messages(id INTEGER PRIMARY KEY AUTOINCREMENT,trip_id TEXT NOT NULL REFERENCES trips(id),role TEXT NOT NULL,sender_id TEXT NOT NULL,body TEXT NOT NULL,created_at TEXT NOT NULL);
--> statement-breakpoint
CREATE INDEX trip_messages_cursor ON trip_messages(trip_id,id);
--> statement-breakpoint
CREATE TABLE service_cases(id TEXT PRIMARY KEY,trip_id TEXT NOT NULL REFERENCES trips(id),role TEXT NOT NULL,owner_id TEXT NOT NULL,kind TEXT NOT NULL,description TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'open',assigned_to TEXT NOT NULL DEFAULT '',created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE case_messages(id INTEGER PRIMARY KEY AUTOINCREMENT,case_id TEXT NOT NULL REFERENCES service_cases(id),role TEXT NOT NULL,sender_id TEXT NOT NULL,body TEXT NOT NULL,created_at TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE reservations(id TEXT PRIMARY KEY,rider_id TEXT NOT NULL REFERENCES riders(id),quote_id TEXT NOT NULL UNIQUE REFERENCES ride_quotes(id),pickup_at TEXT NOT NULL,dispatch_at TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'scheduled',trip_id TEXT UNIQUE,error TEXT NOT NULL DEFAULT '',created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE reservation_claims(reservation_id TEXT PRIMARY KEY REFERENCES reservations(id),claimed_at TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE trip_receipts(trip_id TEXT PRIMARY KEY REFERENCES trips(id),receipt_number TEXT NOT NULL UNIQUE,created_at TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE refund_requests(id TEXT PRIMARY KEY,rider_id TEXT NOT NULL,amount_halalas INTEGER NOT NULL CHECK(amount_halalas>0),reason TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'requested',provider_payment_id TEXT,provider_response_json TEXT,created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE refund_entries(request_id TEXT PRIMARY KEY REFERENCES refund_requests(id),wallet_tx TEXT NOT NULL UNIQUE);
--> statement-breakpoint
CREATE TABLE ops_checks(key TEXT PRIMARY KEY,state TEXT NOT NULL CHECK(state IN ('pending','verified','blocked')),note TEXT NOT NULL DEFAULT '',evidence TEXT NOT NULL DEFAULT '',verified_by TEXT NOT NULL,updated_at TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE job_runs(id TEXT PRIMARY KEY,status TEXT NOT NULL,details_json TEXT NOT NULL,created_at TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE backup_runs(id TEXT PRIMARY KEY,object_key TEXT NOT NULL,status TEXT NOT NULL,table_counts_json TEXT NOT NULL,created_at TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE request_metrics(id TEXT PRIMARY KEY,path TEXT NOT NULL,status INTEGER NOT NULL,duration_ms INTEGER NOT NULL,created_at TEXT NOT NULL);
--> statement-breakpoint
CREATE INDEX request_metrics_at ON request_metrics(created_at);
--> statement-breakpoint
CREATE TRIGGER reservation_status_guard BEFORE UPDATE OF status ON reservations WHEN NEW.status='dispatching' BEGIN SELECT CASE WHEN OLD.status<>'scheduled' THEN RAISE(ABORT,'RESERVATION_CLAIMED') END; END;

-- PILOT_MIGRATION 0019_refunds_native_push.sql
CREATE UNIQUE INDEX one_refund_per_payment ON refund_requests(provider_payment_id) WHERE provider_payment_id IS NOT NULL;
--> statement-breakpoint
CREATE TABLE refund_claims(request_id TEXT PRIMARY KEY REFERENCES refund_requests(id),claimed_at TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE native_device_tokens(token_hash TEXT PRIMARY KEY,token TEXT NOT NULL,role TEXT NOT NULL,actor_id TEXT NOT NULL,platform TEXT NOT NULL,session_hash TEXT NOT NULL,created_at TEXT NOT NULL);

-- PILOT_MIGRATION 0020_document_review_history.sql
﻿ALTER TABLE document_renewals ADD COLUMN reviewed_by TEXT;
--> statement-breakpoint
CREATE TABLE document_review_history (
 id TEXT PRIMARY KEY,
 renewal_id TEXT NOT NULL UNIQUE REFERENCES document_renewals(id),
 captain_id TEXT NOT NULL REFERENCES captain_applications(id),
 kind TEXT NOT NULL,
 decision TEXT NOT NULL CHECK(decision IN ('approved','rejected')),
 reason TEXT NOT NULL,
 reviewer_id TEXT NOT NULL,
 reviewed_at TEXT NOT NULL,
 previous_document_json TEXT,
 previous_expiry TEXT,
 replacement_document_json TEXT NOT NULL,
 replacement_expiry TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX document_history_captain ON document_review_history(captain_id,reviewed_at);

-- PILOT_MIGRATION 0021_staff_security.sql
-- Additive only. Apply locally first; never run remotely during development.
CREATE TABLE staff_accounts (
 id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE COLLATE NOCASE,
 role TEXT NOT NULL, password_hash TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','active','rejected','suspended')),
 permissions TEXT NOT NULL DEFAULT '[]', policy TEXT NOT NULL DEFAULT 'device' CHECK(policy IN ('device','always','account')),
 max_seconds INTEGER NOT NULL DEFAULT 14400 CHECK(max_seconds BETWEEN 3600 AND 28800),
 idle_seconds INTEGER NOT NULL DEFAULT 900 CHECK(idle_seconds BETWEEN 600 AND 1800),
 version INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL
);
CREATE TABLE staff_devices (token_hash TEXT PRIMARY KEY, staff_id TEXT NOT NULL REFERENCES staff_accounts(id), approved_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, revoked_at INTEGER);
CREATE TABLE staff_sessions (token_hash TEXT PRIMARY KEY, staff_id TEXT NOT NULL REFERENCES staff_accounts(id), device_hash TEXT, version INTEGER NOT NULL, started_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, last_activity INTEGER NOT NULL, revoked_at INTEGER, agent TEXT NOT NULL);
CREATE INDEX staff_sessions_employee ON staff_sessions(staff_id, expires_at);
CREATE TABLE staff_approvals (id TEXT PRIMARY KEY, staff_id TEXT NOT NULL REFERENCES staff_accounts(id), kind TEXT NOT NULL CHECK(kind IN ('login','operation')), challenge_hash TEXT, device_hash TEXT, fingerprint TEXT, summary TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','consumed')), created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, approved_by TEXT, approved_at INTEGER);
CREATE INDEX staff_approval_pending ON staff_approvals(status,expires_at);
CREATE TABLE staff_audit (id TEXT PRIMARY KEY, actor TEXT NOT NULL, action TEXT NOT NULL, section TEXT NOT NULL, result TEXT NOT NULL, reference TEXT, approver TEXT, created_at INTEGER NOT NULL);
CREATE INDEX staff_audit_time ON staff_audit(created_at);
CREATE TABLE staff_login_limits (key TEXT PRIMARY KEY, attempts INTEGER NOT NULL, expires_at INTEGER NOT NULL);

-- PILOT_MIGRATION 0022_email_token_identity.sql
-- Existing rows deliberately keep NULL. Their original delivery address cannot
-- be reconstructed safely, so the application rejects them and offers a new link.
ALTER TABLE email_auth_tokens ADD COLUMN target_email TEXT;

-- PILOT_MIGRATION 0023_account_support_requests.sql
-- Reuse the existing support desk for account-level and trip-linked cases.
-- D1 applies migrations transactionally with foreign keys enabled. Keep the
-- child table until its data is copied, then drop the OLD child before parent.
-- Do not turn deferred checks OFF: the transaction must validate at commit.
PRAGMA defer_foreign_keys = ON;

CREATE TABLE service_cases_next(id TEXT PRIMARY KEY,trip_id TEXT REFERENCES trips(id),role TEXT NOT NULL,owner_id TEXT NOT NULL,kind TEXT NOT NULL,description TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'open',assigned_to TEXT NOT NULL DEFAULT '',created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
CREATE TABLE case_messages_next(id INTEGER PRIMARY KEY AUTOINCREMENT,case_id TEXT NOT NULL REFERENCES service_cases_next(id),role TEXT NOT NULL,sender_id TEXT NOT NULL,body TEXT NOT NULL,created_at TEXT NOT NULL,client_request_id TEXT);
INSERT INTO service_cases_next SELECT id,trip_id,role,owner_id,kind,description,status,assigned_to,created_at,updated_at FROM service_cases;
INSERT INTO case_messages_next(id,case_id,role,sender_id,body,created_at) SELECT id,case_id,role,sender_id,body,created_at FROM case_messages;

-- Preserve the AUTOINCREMENT high-water even when its highest rows were deleted.
INSERT INTO sqlite_sequence(name,seq) SELECT 'case_messages_next',seq FROM sqlite_sequence WHERE name='case_messages' AND NOT EXISTS(SELECT 1 FROM sqlite_sequence WHERE name='case_messages_next');
UPDATE sqlite_sequence SET seq=MAX(seq,COALESCE((SELECT seq FROM sqlite_sequence WHERE name='case_messages'),0)) WHERE name='case_messages_next';

DROP TABLE case_messages;
DROP TABLE service_cases;
ALTER TABLE service_cases_next RENAME TO service_cases;
ALTER TABLE case_messages_next RENAME TO case_messages;
CREATE INDEX service_cases_owner_created ON service_cases(role,owner_id,created_at);
CREATE INDEX case_messages_cursor ON case_messages(case_id,id);
CREATE UNIQUE INDEX case_messages_client_request ON case_messages(case_id,role,sender_id,client_request_id) WHERE client_request_id IS NOT NULL;

ALTER TABLE trip_messages ADD COLUMN client_request_id TEXT;
CREATE UNIQUE INDEX trip_messages_client_request ON trip_messages(trip_id,role,sender_id,client_request_id) WHERE client_request_id IS NOT NULL;

-- PILOT_MIGRATION 0024_maintenance_write_fence.sql
-- This migration is required before deploying the maintenance-aware Worker.
-- It changes no business rows. Missing control schema fails closed at runtime.
CREATE TABLE maintenance_state (
  id INTEGER PRIMARY KEY CHECK(id=1),
  mode TEXT NOT NULL CHECK(mode IN ('open','draining','frozen','validating')),
  epoch INTEGER NOT NULL CHECK(epoch>0),
  updated_at TEXT NOT NULL
);
INSERT INTO maintenance_state VALUES(1,'open',1,strftime('%Y-%m-%dT%H:%M:%fZ','now'));

-- Leases deliberately have no automatic expiry: a lost isolate cannot prove
-- that a provider or R2 request stopped. An unresolved lease blocks freezing.
CREATE TABLE maintenance_leases (
  id TEXT PRIMARY KEY,
  epoch INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('request','scheduled')),
  started_at TEXT NOT NULL
);
CREATE TABLE maintenance_effects (
  id TEXT PRIMARY KEY,
  lease_id TEXT NOT NULL,
  epoch INTEGER NOT NULL,
  kind TEXT NOT NULL,
  state TEXT NOT NULL CHECK(state IN ('pending','settled','unknown','resolved')),
  started_at TEXT NOT NULL,
  completed_at TEXT
);
CREATE INDEX maintenance_effects_pending ON maintenance_effects(state);
CREATE TABLE maintenance_transitions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  from_mode TEXT NOT NULL,
  to_mode TEXT NOT NULL,
  epoch INTEGER NOT NULL,
  changed_at TEXT NOT NULL
);
CREATE TABLE maintenance_write_fences (
  id TEXT PRIMARY KEY,
  lease_id TEXT NOT NULL,
  epoch INTEGER NOT NULL
);
CREATE TRIGGER maintenance_require_current_lease BEFORE INSERT ON maintenance_write_fences BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM maintenance_state s JOIN maintenance_leases l
      ON l.epoch=s.epoch
    WHERE s.id=1 AND s.mode IN ('open','draining')
      AND l.id=NEW.lease_id AND l.epoch=NEW.epoch
  ) THEN RAISE(ABORT,'MAINTENANCE_WRITE_FENCED') END;
END;
CREATE TRIGGER maintenance_transition_record AFTER UPDATE ON maintenance_state BEGIN
  INSERT INTO maintenance_transitions(from_mode,to_mode,epoch,changed_at)
    VALUES(OLD.mode,NEW.mode,NEW.epoch,NEW.updated_at);
END;

-- State changes are operator actions, never exposed as an HTTP endpoint.
-- A drain stops new admission; admitted work may finish. A freeze requires
-- durable proof that no admitted/uncertain work or live business remains.
CREATE TRIGGER maintenance_state_transition BEFORE UPDATE ON maintenance_state BEGIN
  SELECT CASE WHEN NOT (
    (OLD.mode='open' AND NEW.mode='draining' AND NEW.epoch=OLD.epoch) OR
    (OLD.mode='draining' AND NEW.mode='open' AND NEW.epoch=OLD.epoch) OR
    (OLD.mode='draining' AND NEW.mode='frozen' AND NEW.epoch=OLD.epoch+1) OR
    (OLD.mode='frozen' AND NEW.mode='validating' AND NEW.epoch=OLD.epoch) OR
    (OLD.mode='validating' AND NEW.mode='frozen' AND NEW.epoch=OLD.epoch) OR
    (OLD.mode IN ('frozen','validating') AND NEW.mode='open' AND NEW.epoch=OLD.epoch+1)
  ) THEN RAISE(ABORT,'MAINTENANCE_INVALID_TRANSITION') END;
  -- This is a strict HTTP admission drain, not a selective booking pause.
  -- Existing journeys needing later HTTP calls must finish before starting it.
  SELECT CASE WHEN NEW.mode='draining' AND (
    EXISTS(SELECT 1 FROM trips WHERE is_demo=0 AND status IN ('matching','arriving','arrived','riding')) OR
    EXISTS(SELECT 1 FROM payment_intents WHERE status='pending') OR
    EXISTS(SELECT 1 FROM driver_payment_intents WHERE status='pending') OR
    EXISTS(SELECT 1 FROM refund_requests WHERE status IN ('requested','submitted_unknown')) OR
    EXISTS(SELECT 1 FROM withdrawal_requests WHERE status='pending') OR
    EXISTS(SELECT 1 FROM reservations WHERE status IN ('scheduled','dispatching'))
  ) THEN RAISE(ABORT,'MAINTENANCE_DRAIN_NOT_EMPTY') END;
  SELECT CASE WHEN NEW.mode='frozen' AND (
    EXISTS(SELECT 1 FROM maintenance_leases) OR
    EXISTS(SELECT 1 FROM maintenance_write_fences) OR
    EXISTS(SELECT 1 FROM maintenance_effects WHERE state IN ('pending','unknown')) OR
    EXISTS(SELECT 1 FROM trips WHERE is_demo=0 AND status IN ('matching','arriving','arrived','riding')) OR
    EXISTS(SELECT 1 FROM payment_intents WHERE status='pending') OR
    EXISTS(SELECT 1 FROM driver_payment_intents WHERE status='pending') OR
    EXISTS(SELECT 1 FROM refund_requests WHERE status IN ('requested','submitted_unknown')) OR
    EXISTS(SELECT 1 FROM withdrawal_requests WHERE status='pending') OR
    EXISTS(SELECT 1 FROM reservations WHERE status IN ('scheduled','dispatching'))
  ) THEN RAISE(ABORT,'MAINTENANCE_DRAIN_NOT_EMPTY') END;
END;

-- PILOT_MIGRATION 0025_destination_requests.sql
-- Local RDEV-004 schema. Quotes and consent are immutable business evidence;
-- applying a captain decision, cash total and audit record is one SQLite write.
CREATE TABLE trip_destination_changes (
  id TEXT PRIMARY KEY,
  trip_id TEXT NOT NULL REFERENCES trips(id),
  rider_id TEXT NOT NULL,
  captain_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('quoted','pending','accepted','rejected','withdrawn','expired','invalidated')),
  pickup_json TEXT NOT NULL,
  old_destination_json TEXT NOT NULL,
  destination_json TEXT NOT NULL,
  old_fare_halalas INTEGER NOT NULL,
  new_fare_halalas INTEGER NOT NULL CHECK(new_fare_halalas BETWEEN 1000 AND 10000000),
  old_cash_due_halalas INTEGER NOT NULL,
  new_cash_due_halalas INTEGER NOT NULL CHECK(new_cash_due_halalas=new_fare_halalas),
  old_quote_id TEXT NOT NULL,
  quote_id TEXT NOT NULL UNIQUE REFERENCES ride_quotes(id),
  route_json TEXT NOT NULL,
  category TEXT NOT NULL,
  commission_bps INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  consented_at TEXT,
  decided_at TEXT
);
CREATE INDEX destination_changes_trip ON trip_destination_changes(trip_id,created_at);
CREATE UNIQUE INDEX one_open_destination_change ON trip_destination_changes(trip_id) WHERE status IN ('quoted','pending');

CREATE TRIGGER destination_change_insert BEFORE INSERT ON trip_destination_changes BEGIN
  SELECT CASE WHEN NEW.status<>'quoted' OR NEW.consented_at IS NOT NULL OR NOT EXISTS (
    SELECT 1 FROM trips t JOIN trip_commerce c ON c.trip_id=t.id JOIN ride_quotes q ON q.id=c.quote_id
    WHERE t.id=NEW.trip_id AND t.rider_id=NEW.rider_id AND t.driver_id=NEW.captain_id
      AND t.is_demo=0 AND t.status IN ('arriving','arrived','riding') AND t.payment_status='cash_due'
      AND t.pickup_json=NEW.pickup_json AND t.destination_json=NEW.old_destination_json
      AND t.fare_halalas=NEW.old_fare_halalas AND t.commission_bps=NEW.commission_bps
      AND c.method='cash' AND c.discount_halalas=0 AND c.coupon IS NULL
      AND c.cash_due_halalas=NEW.old_cash_due_halalas AND c.cash_due_halalas=t.fare_halalas
      AND c.quote_id=NEW.old_quote_id AND q.category=NEW.category
      AND NOT EXISTS(SELECT 1 FROM trip_settlements WHERE trip_id=t.id)
      AND NOT EXISTS(SELECT 1 FROM trip_negotiations WHERE trip_id=t.id)
      AND NOT EXISTS(SELECT 1 FROM trip_options WHERE trip_id=t.id AND json_array_length(stops_json)>0)
  ) THEN RAISE(ABORT,'DESTINATION_TRIP_CHANGED') END;
END;

CREATE TRIGGER destination_change_immutable BEFORE UPDATE ON trip_destination_changes BEGIN
  SELECT CASE WHEN NEW.id IS NOT OLD.id OR NEW.trip_id IS NOT OLD.trip_id OR NEW.rider_id IS NOT OLD.rider_id
    OR NEW.captain_id IS NOT OLD.captain_id OR NEW.pickup_json IS NOT OLD.pickup_json
    OR NEW.old_destination_json IS NOT OLD.old_destination_json OR NEW.destination_json IS NOT OLD.destination_json
    OR NEW.old_fare_halalas IS NOT OLD.old_fare_halalas OR NEW.new_fare_halalas IS NOT OLD.new_fare_halalas
    OR NEW.old_cash_due_halalas IS NOT OLD.old_cash_due_halalas OR NEW.new_cash_due_halalas IS NOT OLD.new_cash_due_halalas
    OR NEW.old_quote_id IS NOT OLD.old_quote_id OR NEW.quote_id IS NOT OLD.quote_id OR NEW.route_json IS NOT OLD.route_json
    OR NEW.category IS NOT OLD.category OR NEW.commission_bps IS NOT OLD.commission_bps
    OR NEW.created_at IS NOT OLD.created_at OR (OLD.consented_at IS NOT NULL AND NEW.consented_at IS NOT OLD.consented_at)
    THEN RAISE(ABORT,'DESTINATION_IMMUTABLE') END;
  SELECT CASE WHEN NOT (
    (OLD.status='quoted' AND NEW.status IN ('pending','withdrawn','expired','invalidated')) OR
    (OLD.status='pending' AND NEW.status IN ('accepted','rejected','withdrawn','expired','invalidated'))
  ) THEN RAISE(ABORT,'DESTINATION_REQUEST_CONFLICT') END;
  SELECT CASE WHEN NEW.status IN ('pending','accepted') AND (
    julianday(NEW.expires_at)<=julianday('now') OR NEW.consented_at IS NULL OR NOT EXISTS (
      SELECT 1 FROM trips t JOIN trip_commerce c ON c.trip_id=t.id
      WHERE t.id=NEW.trip_id AND t.rider_id=NEW.rider_id AND t.driver_id=NEW.captain_id
        AND t.is_demo=0 AND t.status IN ('arriving','arrived','riding') AND t.payment_status='cash_due'
        AND t.pickup_json=NEW.pickup_json AND t.destination_json=NEW.old_destination_json
        AND t.fare_halalas=NEW.old_fare_halalas AND t.commission_bps=NEW.commission_bps
        AND c.method='cash' AND c.discount_halalas=0 AND c.coupon IS NULL
        AND c.cash_due_halalas=NEW.old_cash_due_halalas AND c.quote_id=NEW.old_quote_id
        AND NOT EXISTS(SELECT 1 FROM trip_settlements WHERE trip_id=t.id)
        AND NOT EXISTS(SELECT 1 FROM trip_negotiations WHERE trip_id=t.id)
        AND NOT EXISTS(SELECT 1 FROM trip_options WHERE trip_id=t.id AND json_array_length(stops_json)>0)
        AND NOT EXISTS(SELECT 1 FROM account_controls WHERE role='rider' AND account_id=t.rider_id AND suspended=1)
        AND NOT EXISTS(SELECT 1 FROM account_controls WHERE role='captain' AND account_id=t.driver_id AND suspended=1)
    )
  ) THEN RAISE(ABORT,'DESTINATION_TRIP_CHANGED') END;
END;

CREATE TRIGGER destination_change_apply AFTER UPDATE OF status ON trip_destination_changes WHEN NEW.status='accepted' BEGIN
  UPDATE trip_commerce SET quote_id=NEW.quote_id,cash_due_halalas=NEW.new_cash_due_halalas WHERE trip_id=NEW.trip_id;
  UPDATE trips SET destination_json=NEW.destination_json,fare_halalas=NEW.new_fare_halalas,updated_at=NEW.decided_at WHERE id=NEW.trip_id;
  DELETE FROM road_route_cache WHERE cache_key='live-eta:'||NEW.trip_id;
END;

CREATE TRIGGER destination_change_invalidate AFTER UPDATE OF status,driver_id,rider_id,destination_json,fare_halalas ON trips BEGIN
  UPDATE trip_destination_changes SET status='invalidated',decided_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
    WHERE trip_id=NEW.id AND status IN ('quoted','pending') AND (
      NEW.status NOT IN ('arriving','arrived','riding') OR NEW.driver_id IS NOT captain_id OR NEW.rider_id IS NOT rider_id
      OR NEW.destination_json<>old_destination_json OR NEW.fare_halalas<>old_fare_halalas
    );
END;

CREATE TRIGGER destination_change_audit_insert AFTER INSERT ON trip_destination_changes BEGIN
  INSERT INTO operation_events VALUES('destination:'||NEW.id||':quoted','rider','destination_change_quoted',NEW.rider_id,NEW.trip_id,
    json_object('changeId',NEW.id,'destination',json(NEW.destination_json),'oldFare',NEW.old_fare_halalas,'newFare',NEW.new_fare_halalas,'fareDifference',NEW.new_fare_halalas-NEW.old_fare_halalas,'provider',json_extract(NEW.route_json,'$.provider')),NEW.created_at);
END;
CREATE TRIGGER destination_change_audit_update AFTER UPDATE OF status ON trip_destination_changes BEGIN
  INSERT INTO operation_events VALUES('destination:'||NEW.id||':'||NEW.status,
    CASE WHEN NEW.status IN ('accepted','rejected') THEN 'captain' WHEN NEW.status IN ('expired','invalidated') THEN 'system' ELSE 'rider' END,
    'destination_change_'||NEW.status,
    CASE WHEN NEW.status IN ('accepted','rejected') THEN NEW.captain_id ELSE NEW.rider_id END,NEW.trip_id,
    json_object('changeId',NEW.id,'oldDestination',json(NEW.old_destination_json),'destination',json(NEW.destination_json),'oldFare',NEW.old_fare_halalas,'newFare',NEW.new_fare_halalas,'fareDifference',NEW.new_fare_halalas-NEW.old_fare_halalas,'consentedAt',NEW.consented_at),
    COALESCE(NEW.decided_at,NEW.consented_at,strftime('%Y-%m-%dT%H:%M:%fZ','now')));
END;

-- A completion that read the former destination/fare must not settle after an
-- accepted change. The caller retries with the synchronized cash total.
CREATE TRIGGER destination_completion_snapshot BEFORE INSERT ON operation_events
WHEN NEW.action='trip_completion_snapshot' BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM trips t JOIN trip_commerce c ON c.trip_id=t.id WHERE t.id=NEW.entity_id AND t.status='riding'
      AND t.driver_id=json_extract(NEW.details_json,'$.driver')
      AND t.destination_json=json_extract(NEW.details_json,'$.destination')
      AND t.fare_halalas=json_extract(NEW.details_json,'$.fare')
      AND t.commission_bps=json_extract(NEW.details_json,'$.commission')
      AND c.cash_due_halalas=json_extract(NEW.details_json,'$.cashDue')
      AND c.quote_id=json_extract(NEW.details_json,'$.quoteId')
      AND c.method=json_extract(NEW.details_json,'$.method')
      AND c.discount_halalas=json_extract(NEW.details_json,'$.discount')
  ) THEN RAISE(ABORT,'DESTINATION_TRIP_CHANGED') END;
END;

-- PILOT_MIGRATION 0026_captain_upload_intents.sql
-- Private upload reservations. No storage permission or application is created here.
CREATE TABLE captain_upload_intents (
  id TEXT PRIMARY KEY NOT NULL,
  actor TEXT NOT NULL,
  session_hash TEXT NOT NULL CHECK(length(session_hash)=64),
  purpose TEXT NOT NULL CHECK(purpose IN ('application','renewal')),
  manifest_json TEXT NOT NULL CHECK(length(manifest_json) BETWEEN 2 AND 4096),
  created_ms INTEGER NOT NULL,
  expires_ms INTEGER NOT NULL CHECK(expires_ms > created_ms)
);
CREATE INDEX captain_upload_actor_expiry ON captain_upload_intents(actor, expires_ms);

-- PILOT_MIGRATION ledger-guard.sql
CREATE TABLE mishwar_private_pilot_scope (
 singleton INTEGER PRIMARY KEY CHECK (singleton=1),
 purpose TEXT NOT NULL CHECK (purpose='closed_production_one_ride')
);
INSERT INTO mishwar_private_pilot_scope VALUES (1,'closed_production_one_ride');
CREATE TRIGGER pilot_one_live_or_completed_ride BEFORE INSERT ON trips
WHEN NEW.is_demo<>0 OR NEW.status<>'matching' OR EXISTS (
 SELECT 1 FROM trips WHERE status NOT IN ('cancelled','expired')
)
BEGIN SELECT RAISE(ABORT,'PILOT_RIDE_LIMIT'); END;
CREATE TRIGGER pilot_wallet_only BEFORE INSERT ON trip_commerce
WHEN NEW.method<>'wallet'
BEGIN SELECT RAISE(ABORT,'PILOT_PRELOADED_TEST_WALLET_ONLY'); END;
CREATE TRIGGER pilot_no_payment_intents BEFORE INSERT ON payment_intents
BEGIN SELECT RAISE(ABORT,'PILOT_PAYMENT_DISABLED'); END;
CREATE TRIGGER pilot_no_withdrawals BEFORE INSERT ON withdrawal_requests
BEGIN SELECT RAISE(ABORT,'PILOT_WITHDRAWAL_DISABLED'); END;
