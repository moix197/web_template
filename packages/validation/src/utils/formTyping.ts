//import { PublicKey } from "@solana/web3.js";

function validatePlainText(value: string) {
    // Regular expression to match only letters
    const textRegex = /^[a-zA-Z]+$/;
    let isValid = textRegex.test(value);
    return {
        err: !isValid,
        message: isValid ? "" : "only letters are allowed",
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

    const textRegex = /^[a-zA-Z0-9-:_.,/@\s\\n]+$/;
    let isValid = textRegex.test(value);
    return {
        err: !isValid,
        message: isValid ? "" : "only letters, numbers, and -_.,@ are allowed",
    };
}

function validateNumbers(value: string) {
    // Regular expression to match only numbers
    const numbersRegex = /^[0-9]*$/;
    let isValid = numbersRegex.test(value);
    return {
        err: !isValid,
        message: isValid ? "" : "only numbers are allowed",
    };
}

function validatePrice(value: string) {
    const numbersRegex = /^[0-9.]*$/;
    let isValid = numbersRegex.test(value);
    return {
        err: !isValid,
        message: isValid
            ? ""
            : "Price format is incorrect, please only use numbers and .",
    };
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
    //	const emailRegex = /^[a-zA-Z0-9._-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,6}$/;
    const emailRegex = /^[a-zA-Z0-9._-]+@[a-zA-Z0-9.-]+\.com$/;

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

function validateDate(value: any) {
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
    if (value.includes('\0')) {
        return {
            err: true,
            message: "Invalid characters in credential",
        };
    }

    // Allow any printable characters
    // Allows letters, numbers, spaces, and special characters commonly found in API keys
    // This is intentionally permissive for maximum compatibility
    const apiCredentialRegex = /^[\x20-\x7E]+$/;  // Printable ASCII characters

    const isValid = apiCredentialRegex.test(value);

    return {
        err: !isValid,
        message: isValid ? "" : "Invalid API credential format",
    };
}

export {
    validatePlainText,
    validateAmpleText,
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
};
