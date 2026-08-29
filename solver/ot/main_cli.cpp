// Headless CLI driver for the Caustic-Design optimal-transport stage.
//
// Subcommands (mirroring the original Qt GUI actions):
//   ot      Algorithm -> Compute Optimal Transport
//   interp  Algorithm -> Compute Interpolation
//
// Images must be PGM (P2/P5); the Python pipeline converts PNG -> PGM.

#include <cstdlib>
#include <cstring>
#include <iostream>
#include <string>

#include "scene.h"
#include "window.h"
#include "glviewer.h"
#include "optimal_transport.h"
#include "interpolation.h"

static void usage()
{
    std::cerr <<
        "usage:\n"
        "  caustic_ot ot --target T.pgm --source S.pgm --sites N --levels L \\\n"
        "                --out-dat sites.dat --out-weights sites.weights\n"
        "                [--stall-iters N]   accept a level's solution once gnorm has not\n"
        "                                    improved for N iterations and <=1% sites are\n"
        "                                    hidden (sparse targets can otherwise never stop)\n"
        "      Compute the optimal transport between source and target image.\n"
        "      Writes the dithered source point set (.dat) and its OT weights.\n"
        "\n"
        "  caustic_ot interp --image T.pgm --dat sites.dat --weights sites.weights \\\n"
        "                    --points lightorigin.dat --out interpolated.dat\n"
        "      Interpolate the OT map at the mesh light-origin points\n"
        "      (produced by caustic_surface vertices).\n";
}

static std::string arg_value(int argc, char** argv, const std::string& key,
                             const std::string& fallback = "", bool required = false)
{
    for (int i = 2; i + 1 < argc; ++i)
        if (key == argv[i]) return std::string(argv[i + 1]);
    if (required)
    {
        std::cerr << "missing required argument: " << key << std::endl;
        usage();
        std::exit(2);
    }
    return fallback;
}

static int run_ot(int argc, char** argv)
{
    const std::string target  = arg_value(argc, argv, "--target", "", true);
    const std::string source  = arg_value(argc, argv, "--source", "", true);
    const int sites           = std::atoi(arg_value(argc, argv, "--sites", "5000").c_str());
    const int levels          = std::atoi(arg_value(argc, argv, "--levels", "3").c_str());
    const std::string out_dat = arg_value(argc, argv, "--out-dat", "", true);
    const std::string out_wts = arg_value(argc, argv, "--out-weights", "", true);
    const bool use_gd         = arg_value(argc, argv, "--gradient-descent", "0") == "1";
    const int stall_iters     = std::atoi(arg_value(argc, argv, "--stall-iters", "0").c_str());

    Scene* m_scene      = new Scene(); // target
    Scene* source_scene = new Scene();

    m_scene->load_image(target);
    source_scene->load_image(source);

    MainWindow win;
    GlViewer viewer;

    std::cout << "== optimal transport: " << sites << " sites, "
              << levels << " levels ==" << std::endl;

    OptimalTransport ot(m_scene, source_scene, &win, &viewer, levels, sites);
    ot.stall_iters = stall_iters;
    if (stall_iters > 0)
        std::cout << "   stall acceptance after " << stall_iters
                  << " iterations without gnorm improvement (<=1% hidden sites)" << std::endl;
    ot.runOptimalTransport(use_gd);

    source_scene->save_weights(out_wts);

    // Write ALL sites (hidden ones included) so sites.dat and sites.weights
    // have the same row count and order. collect_visible_points() skipped
    // hidden sites, which silently misaligned the two files whenever a run
    // ended with hidden vertices (e.g. via --stall-iters) and turned the
    // interpolated map into garbage. Hidden sites re-hide themselves when the
    // regular triangulation is rebuilt with the same weights, so including
    // them is harmless.
    std::vector<Point> points;
    std::vector<FT> all_weights;
    source_scene->collect_sites(points, all_weights);
    source_scene->save_dat(out_dat, points);

    std::cout << "wrote " << out_dat << " and " << out_wts << std::endl;
    return 0;
}

static int run_interp(int argc, char** argv)
{
    const std::string image   = arg_value(argc, argv, "--image", "", true);
    const std::string dat     = arg_value(argc, argv, "--dat", "", true);
    const std::string wfile   = arg_value(argc, argv, "--weights", "", true);
    const std::string pfile   = arg_value(argc, argv, "--points", "", true);
    const std::string out     = arg_value(argc, argv, "--out", "", true);
    const int sites           = std::atoi(arg_value(argc, argv, "--sites", "5000").c_str());

    Scene* m_scene       = new Scene();
    Scene* source_scene  = new Scene();
    Scene* compute_scene = new Scene();

    // mirrors MainWindow::on_actionComputeInterpolation_triggered
    m_scene->load_image(image);
    compute_scene->load_image(image);
    source_scene->load_image(image);

    source_scene->load_points(dat);
    m_scene->load_points(dat);
    compute_scene->load_points(dat);

    std::vector<FT> weights = m_scene->load_weights(wfile);
    std::cout << "loaded " << weights.size() << " weights" << std::endl;
    m_scene->update_weights(weights, false);
    m_scene->update_triangulation();

    source_scene->load_dat(pfile, source_scene->getLightPointsSource());
    std::cout << "light points source size "
              << source_scene->getLightPointsSource().size() << std::endl;

    MainWindow win;
    Interpolation inter(m_scene, source_scene, compute_scene, sites, &win);
    inter.runInterpolation(image, dat);

    m_scene->save_dat(out, m_scene->getLightPointsTarget());
    std::cout << "wrote " << out << std::endl;
    return 0;
}

int main(int argc, char** argv)
{
    srand(1);
    if (argc < 2)
    {
        usage();
        return 2;
    }

    const std::string cmd = argv[1];
    if (cmd == "ot")     return run_ot(argc, argv);
    if (cmd == "interp") return run_interp(argc, argv);

    usage();
    return 2;
}
