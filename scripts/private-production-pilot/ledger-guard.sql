-- For the separate closed production pilot D1 database only. Never install on the live ledger.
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
