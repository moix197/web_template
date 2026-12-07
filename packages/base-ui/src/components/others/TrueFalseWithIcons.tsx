import { FaCheckCircle } from "@react-icons/all-files/fa/FaCheckCircle";
import { IoCloseCircle } from "@react-icons/all-files/io5/IoCloseCircle";

function TrueFalseWithIcons({ value = false }: { value?: unknown }) {
    return (
        <div>
            {value ? (
                <FaCheckCircle className="w-6 h-6 text-green-500 animate-bounce_in"></FaCheckCircle>
            ) : (
                <IoCloseCircle className="w-6 h-6 text-red-500 animate-bounce_in"></IoCloseCircle>
            )}
        </div>
    );
}

export { TrueFalseWithIcons };
