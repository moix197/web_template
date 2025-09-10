import "./Loader.scss";

const Loader = ({ loading = false, className }) => {
  if (!loading) return null;

  return (
    <div className={`loader-container ${className}`}>
    </div>
  );
};

export default Loader;
