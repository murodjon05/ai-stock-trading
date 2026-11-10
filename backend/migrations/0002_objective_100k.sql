UPDATE trading_config
SET
    initial_equity_usd = '100000.00',
    target_equity_usd = '120000.00',
    updated_at = CURRENT_TIMESTAMP
WHERE id = 1;
