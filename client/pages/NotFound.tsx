import { Link } from "react-router-dom";

const NotFound = () => {
  return (
    <div className="min-h-screen flex items-center justify-center px-6 py-12">
      <div className="w-full max-w-[600px] rounded-lg border bg-card/70 backdrop-blur-md p-8 text-center shadow-lg">
        <h1 className="text-5xl font-bold tracking-tight text-foreground mb-4">404</h1>
        <p className="text-base text-muted-foreground mb-6">
          The page you’re looking for doesn’t exist.
        </p>
        <Link
          to="/"
          className="inline-flex items-center justify-center rounded-md bg-primary text-primary-foreground hover:bg-accent transition-colors px-5 py-3 text-sm font-medium"
        >
          Return Home
        </Link>
      </div>
    </div>
  );
};

export default NotFound;
