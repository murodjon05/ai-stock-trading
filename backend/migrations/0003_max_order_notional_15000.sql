UPDATE trading_config
SET
    max_order_notional_usd = '15000.00',
    updated_at = CURRENT_TIMESTAMP
WHERE id = 1;
