import { FaCheckCircle } from "@react-icons/all-files/fa/FaCheckCircle";
import { FaCircle } from "@react-icons/all-files/fa/FaCircle";

function TrueFalseWithIcons({ value = false }) {
	return (
		<div>
			{value ? (
				<FaCheckCircle className="w-6 h-6 text-green-500"></FaCheckCircle>
			) : (
				<FaCircle className="w-6 h-6 text-red-500"></FaCircle>
			)}
		</div>
	);
}

export { TrueFalseWithIcons };
