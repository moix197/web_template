import { isRecord as isObjectLike } from "@moix197/helpers/src/configHelpers/readFormFields";
import type { ValidatedFieldOption } from "@moix197/helpers/src/types/config/configFieldTypes";

//import { PublicKey } from "@solana/web3.js";

function validatePlainText(value: string) {
    // Allow letters (all languages), spaces, hyphens, and apostrophes
    // For names like: José García, Mary-Jane, O'Brien, François
    // Block: numbers, punctuation (periods, commas, etc.), XSS characters
    const dangerousChars = /<|>|`|[0-9.,;:!?@#$%^&*()+=[\]{}|\\/"]/;
    let isValid = !dangerousChars.test(value) && value.trim().length > 0;

    return {
        err: !isValid,
        message: isValid ? "" : "Only letters, spaces, hyphens, and apostrophes are allowed",
    };
}

function validateAmpleText(value: string) {
    // Regular expression to match letters, numbers, and "-_.,@"
    //also allow empty strings when the value is empty

    if (value == "") {
        return {
            err: false,
        };
    }

    // Block dangerous characters that could cause XSS or code injection:
    // < > (HTML tags), ` (template literals/shell commands)
    const dangerousChars = /<|>|`/;
    let isValid = !dangerousChars.test(value);

    return {
        err: !isValid,
        message: isValid ? "" : "HTML tags and backticks are not allowed",
    };
}

function validateRichText(value: string) {
    // Early, user-facing rejection of obvious XSS in TipTap HTML. This blocklist is
    // NOT the security boundary: richText values are run through the allow-list
    // sanitizer (sanitizeRichTextHtml) on write and again before rendering.

    if (value === "") {
        return { err: false };
    }

    if (typeof value !== "string") {
        return { err: true, message: "Rich text must be a string" };
    }

    // Block dangerous HTML tags (XSS prevention)
    const dangerousTags = /<(script|iframe|object|embed|style|link|meta|form|input|button|select|textarea)[^>]*>/gi;
    if (dangerousTags.test(value)) {
        return {
            err: true,
            message: "Unsafe HTML tags detected",
        };
    }

    // Block dangerous attributes (XSS prevention)
    // Matches: onclick, onerror, onload, javascript:, data:text/html, etc.
    const dangerousAttrs = /\s(on\w+|javascript:|data:text\/html|formaction|srcdoc)\s*=/gi;
    if (dangerousAttrs.test(value)) {
        return {
            err: true,
            message: "Unsafe HTML attributes detected",
        };
    }

    // Block backticks (shell injection prevention)
    if (value.includes("`")) {
        return {
            err: true,
            message: "Backticks are not allowed",
        };
    }

    return { err: false };
}

function validateNumbers(value: string) {
    // Empty string is valid (handled separately by validateEmptyString)
    if (value === "") {
        return { err: false };
    }

    // Pattern: optional digits, optional single decimal point, optional digits
    // Examples: "19", "19.99", ".99", "19." all valid
    // Rejects: "19..99", "19.99.00", "abc"
    const numbersRegex = /^[0-9]*\.?[0-9]*$/;

    // Ensure at least one digit exists (reject "." alone)
    const hasDigit = /[0-9]/.test(value);

    let isValid = numbersRegex.test(value) && hasDigit;

    return {
        err: !isValid,
        message: isValid ? "" : "only numbers and decimal point are allowed",
    };
}

/**
 * @deprecated Use validateNumbers instead - both now support decimals
 * Kept for backward compatibility
 */
function validatePrice(value: string) {
    // Deprecated: Use validateNumbers instead
    return validateNumbers(value);
}

function validateName(value: string) {
    const alphaNumericRegex = /^[a-zA-Z0-9\s]*$/;
    let isValid = alphaNumericRegex.test(value);
    return {
        err: !isValid,
        message: isValid
            ? ""
            : "only numbers, letters and blank spaces are allowed",
    };
}

function validatePlainTextNumber(value: string) {
    // Regular expression to match only letters and numbers
    const alphaNumericRegex = /^[a-zA-Z0-9]*$/;
    let isValid = alphaNumericRegex.test(value);
    return {
        err: !isValid,
        message: isValid ? "" : "only letters or numbers are allowed",
    };
}

//add a function to validate URLs
function validateURL(value: string) {
    const urlRegex = /^(http|https):\/\/[^ "]+$/;
    let isValid = urlRegex.test(value);
    return {
        err: !isValid,
        message: isValid ? "" : "please enter a valid URL",
    };
}

//add a function to validate emails
function validateEmail(value: string) {
    // Supports all TLDs, multi-part domains (.com.ar), and email tags (user+tag@domain.com)
    const emailRegex = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;

    let isValid = emailRegex.test(value);
    return {
        err: !isValid,
        message: isValid ? "" : "please enter a valid email",
    };
}

function validateRelativeURL(value: string) {
    const urlRegex = /^(\/?[^ "]+)$/;
    let isValid = urlRegex.test(value);

    return {
        err: !isValid,
        message: isValid ? "" : "Please enter a valid relative URL",
    };
}

/*function validateWalletAddress(value, isTyping = false) {
	if (isTyping && value == "") {
		return {
			err: false,
		};
	}

	let address;

	try {
		address = new PublicKey(value);
	} catch (error) {
		return {
			err: true,
			message: "Please enter a valid wallet address",
		};
	}

	if (PublicKey.isOnCurve(address)) {
		return {
			err: false,
		};
	}

	return {
		err: true,
		message: "Please check the address",
	};
}

function validateMultiWalletAddress(ary) {
	if (ary.length == 0) {
		return {
			err: true,
			message: "field cannot be empty",
		};
	}

	for (const item of ary) {
		let result = validateWalletAddress(item);
		if (result.err) {
			return {
				err: true,
				message: `${item} wallet address not valid`,
			};
		}
	}

	return {
		err: false,
	};
}*/

function validateDateIsCompleted(value: string) {
    let isValid = value.length == 8;
    return {
        err: !isValid,
        message: isValid
            ? ""
            : "please introduce a date with the format DD/MM/YYYY",
    };
}

function validateDate(value: unknown) {
    // The InputDate component passes Date objects, which Mongoose expects

    if (!value) {
        return {
            err: true,
            message: "Date is required",
        };
    }

    // Handle Date objects directly
    if (value instanceof Date) {
        // Check if the date is valid (not NaN)
        if (isNaN(value.getTime())) {
            return {
                err: true,
                message: "Invalid date",
            };
        }

        return {
            err: false,
            message: "",
        };
    }

    // Handle ISO date strings (fallback for other cases)
    if (typeof value === "string") {
        // Allow empty strings for optional dates
        if (value.trim() === "") {
            return {
                err: false,
                message: "",
            };
        }

        const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;
        if (!isoDateRegex.test(value)) {
            return {
                err: true,
                message: "Invalid date format",
            };
        }

        const parsedDate = new Date(value);
        if (isNaN(parsedDate.getTime())) {
            return {
                err: true,
                message: "Invalid date",
            };
        }

        return {
            err: false,
            message: "",
        };
    }

    return {
        err: true,
        message: "Invalid date type",
    };
}

function validateEmptyString(value: string) {
    let error = false;

    //I need to validate that the string is not empty but allow values like 0

    if (value?.length === 0) {
        return {
            err: true,
            message: "value is empty",
        };
    }

    return {
        err: error,
    };
}

function validateApiCredential(value: string) {
    // Check if empty
    if (!value || value.length === 0) {
        return {
            err: true,
            message: "API credential cannot be empty",
        };
    }

    // Check for null bytes (security)
    if (value.includes("\0")) {
        return {
            err: true,
            message: "Invalid characters in credential",
        };
    }

    // Allow any printable characters
    // Allows letters, numbers, spaces, and special characters commonly found in API keys
    // This is intentionally permissive for maximum compatibility
    const apiCredentialRegex = /^[\x20-\x7E]+$/; // Printable ASCII characters

    const isValid = apiCredentialRegex.test(value);

    return {
        err: !isValid,
        message: isValid ? "" : "Invalid API credential format",
    };
}

// Origins a stored file URL may use. Read as literal NEXT_PUBLIC_* accesses so
// Next.js inlines them in client bundles as well.
function getFileStorageUrlPrefixes(): string[] {
    const prefixes: string[] = [];
    const supabaseUrl = parseHttpUrl(process.env.NEXT_PUBLIC_SUPABASE_URL);
    if (supabaseUrl) prefixes.push(`${supabaseUrl.origin}/storage/v1/`);
    const localBaseUrl = parseHttpUrl(process.env.NEXT_PUBLIC_IMAGE_BASE_URL);
    if (localBaseUrl) prefixes.push(localBaseUrl.href.replace(/\/+$/, "") + "/");
    return prefixes;
}

function parseHttpUrl(value: unknown): URL | null {
    if (typeof value !== "string" || value.length === 0) return null;
    try {
        const parsed = new URL(value);
        return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed : null;
    } catch {
        return null;
    }
}

/**
 * True when `url` points at the configured file storage (Supabase storage path or
 * the local NEXT_PUBLIC_IMAGE_BASE_URL). With no storage configured, only https URLs pass.
 */
function isAllowedFileUrl(url: unknown, prefixes: string[] = getFileStorageUrlPrefixes()): boolean {
    if (typeof url !== "string") return false;
    let parsed: URL;
    try {
        parsed = new URL(url);
    } catch {
        return false;
    }
    if (parsed.username || parsed.password) return false;
    if (prefixes.length === 0) return parsed.protocol === "https:";
    return prefixes.some((prefix) => parsed.href.startsWith(prefix));
}

function validateFileObject(value: unknown) {
    // Allow null or undefined for optional file fields
    if (value === null || value === undefined) {
        return {
            err: false,
        };
    }

    // Must be an object
    if (!isObjectLike(value) || Array.isArray(value)) {
        return {
            err: true,
            message: "File must be an object or null",
        };
    }

    // Required fields
    if (!value.fileId || !value.name || !value.url) {
        return {
            err: true,
            message: "File object must have fileId, name, and url",
        };
    }

    // Validate fileId is a string (MongoDB ObjectId)
    if (typeof value.fileId !== "string" || value.fileId.length === 0) {
        return {
            err: true,
            message: "File ID must be a non-empty string",
        };
    }

    // Validate name (prevent XSS)
    if (typeof value.name !== "string") {
        return {
            err: true,
            message: "File name must be a string",
        };
    }

    // Block dangerous characters in filename (XSS prevention)
    const dangerousChars = /<|>|`|&|\||;/;
    if (dangerousChars.test(value.name)) {
        return {
            err: true,
            message: "File name contains invalid characters",
        };
    }

    // Validate URL
    if (typeof value.url !== "string" || value.url.length === 0) {
        return {
            err: true,
            message: "File URL must be a non-empty string",
        };
    }

    // Only URLs on our own storage: the server may later read this file.
    if (!isAllowedFileUrl(value.url)) {
        return {
            err: true,
            message: "File URL must point to the configured file storage",
        };
    }

    // Optional fields validation
    if (value.mimeType !== undefined && typeof value.mimeType !== "string") {
        return {
            err: true,
            message: "MIME type must be a string",
        };
    }

    if (value.size !== undefined && typeof value.size !== "number") {
        return {
            err: true,
            message: "File size must be a number",
        };
    }

    if (value.uploadedAt !== undefined) {
        const dateValidation = validateDate(value.uploadedAt);
        if (dateValidation.err) {
            return {
                err: true,
                message: "Invalid uploadedAt date",
            };
        }
    }

    return {
        err: false,
    };
}

function validateObjectId(value: string) {
    // Allow empty/undefined for new items (MongoDB generates _id on save)
    if (!value || value === "" || value === undefined || value === null) {
        return { err: false };
    }

    // MongoDB ObjectId is exactly 24 hexadecimal characters
    const objectIdPattern = /^[0-9a-fA-F]{24}$/;

    let isValid = objectIdPattern.test(value);
    return {
        err: !isValid,
        message: isValid ? "" : "Invalid ObjectId format (must be 24 hex characters)",
    };
}

function validateMentionsArray(value: unknown) {
    // Allow empty array or null/undefined (no mentions is valid)
    if (!value || value === null || value === undefined) {
        return { err: false };
    }

    if (Array.isArray(value) && value.length === 0) {
        return { err: false };
    }

    // Must be an array
    if (!Array.isArray(value)) {
        return {
            err: true,
            message: "Mentions must be an array",
        };
    }

    // Validate each mention object
    for (const mention of value as unknown[]) {
        // Each mention must be an object
        if (!isObjectLike(mention)) {
            return {
                err: true,
                message: "Each mention must be an object",
            };
        }

        // Validate required subjectId field (userTenant ID)
        if (!mention.subjectId || typeof mention.subjectId !== "string") {
            return {
                err: true,
                message: "Each mention must have a valid subjectId",
            };
        }

        // Validate subjectId is a valid ObjectId
        const objectIdValidation = validateObjectId(mention.subjectId);
        if (objectIdValidation.err) {
            return {
                err: true,
                message: "Mention subjectId must be a valid ObjectId",
            };
        }

        // Validate display object (REQUIRED)
        if (!isObjectLike(mention.display)) {
            return {
                err: true,
                message: "Mention display object is required",
            };
        }

        // Validate name (REQUIRED, XSS prevention)
        if (!mention.display.name || typeof mention.display.name !== "string") {
            return {
                err: true,
                message: "Mention display name is required",
            };
        }
        const dangerousChars = /<|>|`/;
        if (dangerousChars.test(mention.display.name)) {
            return {
                err: true,
                message: "Mention name contains invalid characters",
            };
        }

        // Validate email (REQUIRED - every user must have an email)
        if (
            !mention.display.email ||
            typeof mention.display.email !== "string"
        ) {
            return {
                err: true,
                message: "Mention display email is required",
            };
        }
        const emailValidation = validateEmail(mention.display.email);
        if (emailValidation.err) {
            return {
                err: true,
                message: "Invalid email in mention display",
            };
        }
    }

    return { err: false };
}

function validateBoolean(value: unknown) {
    if (value === true || value === false) return { err: false };
    if (value === "true" || value === "false") return { err: false };
    return { err: true, message: "Value must be true or false" };
}

/** A config select option (`FieldOption`); boolean values come from yes/no selects. */
type SelectOption = ValidatedFieldOption;

// Options may be plain strings or { value, name } objects.
function toAllowedValues(options: readonly SelectOption[]): Set<string | boolean> {
    return new Set(options.map((o) => (typeof o === "string" ? o : o?.value)));
}

function createSelectValidator(options: readonly SelectOption[]) {
    const allowedValues = toAllowedValues(options);
    return function validateSelectOption(value: unknown) {
        if (typeof value !== "string") {
            return { err: true, message: "Invalid option selected" };
        }
        if (!allowedValues.has(value)) {
            return { err: true, message: "Invalid option selected" };
        }
        return { err: false };
    };
}

function createMultiSelectValidator(options: readonly SelectOption[]) {
    const allowedValues = toAllowedValues(options);
    return function validateMultiSelectOptions(value: unknown) {
        if (!Array.isArray(value)) {
            return { err: true, message: "Invalid options selected" };
        }
        for (const item of value) {
            if (typeof item !== "string") {
                return { err: true, message: "Invalid options selected" };
            }
            if (!allowedValues.has(item)) {
                return { err: true, message: "Invalid options selected" };
            }
        }
        return { err: false };
    };
}

function validateUserStatus(value: unknown) {
    let statusValues = ["active", "inactive", "hold", "revision"];
    if (statusValues.some((status) => status === value)) {
        return {
            err: false,
        };
    }

    return {
        err: true,
        message: "Invalid status value, please check and try again",
    };
}

export {
    validateUserStatus,
    validatePlainText,
    validateAmpleText,
    validateRichText,
    validateNumbers,
    validatePlainTextNumber,
    //validateWalletAddress,
    //validateMultiWalletAddress,
    validateDate,
    validateDateIsCompleted,
    validateEmptyString,
    validatePrice,
    validateName,
    validateURL,
    validateEmail,
    validateRelativeURL,
    validateApiCredential,
    validateFileObject,
    isAllowedFileUrl,
    validateObjectId,
    validateMentionsArray,
    validateBoolean,
    createSelectValidator,
    createMultiSelectValidator,
};
