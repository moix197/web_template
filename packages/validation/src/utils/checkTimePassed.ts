function checkTimePassed(timeString: string, hoursPassed = 1) {
	if (!timeString) return;

	// Convert the input UTC date string to a Date object
	const time = new Date(timeString);

	// Get the current date in the same time zone
	const currentDate = new Date();

	// Check if 1 hour has passed
	return currentDate.getTime() - time.getTime() >= hoursPassed * 60 * 60 * 1000;
}

function checkSecondDateComesAfter(firstDate: string, secondDate: string) {
	let result = new Date(secondDate) > new Date(firstDate);
	return result;
}

function checkDateIsAfterToday(date: string) {
	const now = new Date();

	const targetDate = new Date(date);

	return targetDate > now;
}

export { checkTimePassed, checkSecondDateComesAfter, checkDateIsAfterToday };
