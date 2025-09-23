// Simple test script to verify encryption is working
import { encryptCredentials, decryptCredentials, isEncrypted } from "@moix197/helpers";

// Test encryption/decryption functions
function testEncryption() {
    console.log("Testing encryption utilities...");

    const testCredentials = {
        mp_access_token: "test_mp_token_12345",
        mp_user_id: "test_user_123",
        pp_client_id: "test_paypal_client",
        pp_client_secret: "test_paypal_secret"
    };

    const masterKey = "test-encryption-key-256-bits-long-for-testing-purposes-only";
    const salt = "test-salt-value";
    const tenantId = "507f1f77bcf86cd799439011";

    try {
        // Test encryption
        console.log("Original credentials:", testCredentials);

        const encrypted = encryptCredentials(testCredentials, masterKey, salt, tenantId);
        console.log("Encrypted:", encrypted);
        console.log("Is encrypted format:", isEncrypted(encrypted));

        // Test decryption
        const decrypted = decryptCredentials(encrypted, masterKey, salt, tenantId);
        console.log("Decrypted:", decrypted);

        // Verify they match
        const matches = JSON.stringify(testCredentials) === JSON.stringify(decrypted);
        console.log("Encryption/Decryption successful:", matches);

        return matches;
    } catch (error) {
        console.error("Encryption test failed:", error);
        return false;
    }
}

// Test with different tenant IDs to ensure tenant-specific encryption
function testTenantSpecificEncryption() {
    console.log("\nTesting tenant-specific encryption...");

    const credentials = { test_token: "same_token_value" };
    const masterKey = "test-key";
    const salt = "test-salt";

    const tenant1 = "tenant1";
    const tenant2 = "tenant2";

    const encrypted1 = encryptCredentials(credentials, masterKey, salt, tenant1);
    const encrypted2 = encryptCredentials(credentials, masterKey, salt, tenant2);

    console.log("Tenant 1 encrypted:", encrypted1);
    console.log("Tenant 2 encrypted:", encrypted2);
    console.log("Different encryption for different tenants:", encrypted1 !== encrypted2);

    // Verify each can only decrypt with correct tenant ID
    const decrypted1 = decryptCredentials(encrypted1, masterKey, salt, tenant1);
    const decrypted2 = decryptCredentials(encrypted2, masterKey, salt, tenant2);

    console.log("Tenant 1 decrypted correctly:", JSON.stringify(decrypted1) === JSON.stringify(credentials));
    console.log("Tenant 2 decrypted correctly:", JSON.stringify(decrypted2) === JSON.stringify(credentials));
}

// Export for manual testing
export { testEncryption, testTenantSpecificEncryption };

// Run tests if this file is executed directly
if (require.main === module) {
    testEncryption();
    testTenantSpecificEncryption();
}