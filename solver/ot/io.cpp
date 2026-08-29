
#include "scene.h"

#include <string>
#include <fstream>
#include <iostream>
#include "console_color.h"

void Scene::load_image(const std::string& filename, const int width)
{
    bool ok = m_domain.load(filename, width);
    if (!ok) return;
    
    m_rt.set_boundary(m_domain.get_dx(),
                      m_domain.get_dy());
    std::cout << "Dx vs Dy: " << m_domain.get_dx() << " ; " << m_domain.get_dy() << std::endl;
}

void Scene::load_points(const std::string& filename)
{
    if (!m_domain.is_valid()) return;
    
    std::vector<FT> weights;
    std::vector<Point> points;
    if (filename.find(".dat") != std::string::npos)
    {
        load_dat(filename, points);
        weights.resize(points.size(), 0.0);
    }
    
    if (!points.empty())
    {
        clear();
        init_colors(points.size());
        construct_triangulation(points, weights);
        return;
    }
    
    std::cout << red << "try (.dat) file format" << white << std::endl;
    return;
}

void Scene::load_dat(const std::string& filename, std::vector<Point>& points) const
{
    std::ifstream ifs(filename.c_str());
    Point point;
    while (ifs >> point) points.push_back(point);
    ifs.close();
}

bool Scene::load_interpolation_points(const std::string& filename){
    std::ifstream ifs(filename.c_str());
    Point point;
    FT x,y;
    FT maxX,minX,maxY,minY;
    std::vector<Point> points;
    while (ifs >> point) {

        points.push_back(point);
    }

    for(int i=0; i<points.size(); i++){
        if (points[i].x()<minX) minX=i;
        if (points[i].y()<minY) minY=i;
        if (points[i].x()>maxX) maxX=i;
        if (points[i].y()>maxY) maxY=i;

    }
    // FT scalingXfactor = (1 / abs(points[maxX].x())) * m_domain.get_dx();
    // FT scalingYfactor = (1 / abs(points[maxY].y())) * m_domain.get_dy();
    // std::cout<<"scalginXfactor"<<scalingXfactor<<std::endl;
     //std::cout<<"scalginYfactor"<<scalingYfactor<<std::endl;


    for(int i=0; i<points.size(); i++){
        x=points[i].x()*SCALING_X;
        y=points[i].y()*SCALING_Y;
        lightpts.push_back(Point(x,y));
//        if(x<=m_domain.get_dx() && y<=m_domain.get_dy()) lightpts.push_back(Point(x,y));
//        else {
//            std::cout<<"x uninserted"<<x<<std::endl;
//            std::cout<<"y uninserted"<<x<<std::endl;
//            return false;
//        }


    }

    ifs.close();
    return true;
}

std::vector<FT> Scene::load_weights(const std::string& filename) const
{
    std::vector<FT> weights = std::vector<FT>();

    std::ifstream ifs(filename.c_str());
    FT weight;
    while(ifs >> weight) weights.push_back(weight);
    ifs.close();

    return weights;
    //update_weights(weights);
}

void Scene::load_singularities(const std::string& filename, std::vector<PointSingularity>& pSing, std::vector<CurveSingularity>& cSing) const
{
    // SVG singularity loading (TinyXML) is not supported in the headless CLI port.
    (void)filename;
    pSing.clear();
    cSing.clear();
    std::cerr << "load_singularities: not supported in CLI port" << std::endl;
}

void Scene::save_points(const std::string& filename) const
{
    std::vector<Point> points;
    collect_visible_points(points);
    
    if (filename.find(".dat") != std::string::npos)
    {
        save_dat(filename, points);
        return;
    }
    
    if (filename.find(".txt") != std::string::npos)
    {
        save_txt(filename, points);
        return;
    }
    
    if (filename.find(".eps") != std::string::npos)
    {
        save_eps(filename);
        return;
    }

    std::cout << red << "try (.dat, .txt, .eps) file format" << white << std::endl;
}

void Scene::save_weights(const std::string& filename) const
{
    std::vector<Point> foo = std::vector<Point>();
    std::vector<FT> weights = std::vector<FT>();
    collect_sites(foo, weights);

    std::ofstream ofs(filename.c_str());
    ofs.precision(20);

    for(unsigned i = 0; i < weights.size(); i++)
    {
        ofs << weights[i] << std::endl;
    }
    ofs.close();
}

void Scene::save_dat(const std::string& filename, const std::vector<Point>& points) const
{
    std::ofstream ofs(filename.c_str());
    ofs.precision(20);

    for (unsigned i = 0; i < points.size(); ++i)
    {
        ofs << points[i] << std::endl;
    }
    ofs.close();
}

void Scene::save_txt(const std::string& filename, const std::vector<Point>& points) const
{
    std::ofstream ofs(filename.c_str());
    ofs.precision(20);

    ofs << points.size() << std::endl;
    for (unsigned i = 0; i < points.size(); ++i)
    {
        ofs << points[i] << std::endl;
    }
    ofs.close();
}

void Scene::save_eps(const std::string& filename) const
{
    double dx = m_domain.get_dx();
    double dy = m_domain.get_dy();

    double scale = 512.0;
    double radius = 0.002;

    double wx = dx * scale;
    double wy = dy * scale;

    double min_x = 0;
    double max_x = 2.0 * wx;
    double min_y = 0;
    double max_y = 2.0 * wy;

    std::ofstream ofs(filename.c_str());
    ofs.precision(20);

    ofs << "%!PS-Adobe-3.1 EPSF-3.0\n";
    ofs << "%%HiResBoundingBox: " 
    << min_x << " " << min_y << " " << max_x << " " << max_y << std::endl;
    ofs << "%%BoundingBox: " 
    << min_x << " " << min_y << " " << max_x << " " << max_y << std::endl;
    ofs << "%%CropBox: " 
    << min_x << " " << min_y << " " << max_x << " " << max_y << "\n";
    
    ofs << "/radius { " << radius << " } def\n";
    ofs << "/p { radius 0 360 arc closepath fill stroke } def\n";
    ofs << "gsave " << scale << " " << scale << " scale\n";
    ofs << "0 0 0 setrgbcolor" << std::endl;

    for (unsigned i = 0; i < m_vertices.size(); ++i) 
    {
        Vertex_handle vi = m_vertices[i];
        if (vi->is_hidden()) continue;

        const Point& pi = vi->get_position();
        ofs << pi.x() + dx << " " << pi.y() + dy << " p" << std::endl;
    }
    ofs << "grestore" << std::endl;
    ofs.close();
}


void Scene::save_interpolation_dat(const std::string &filename) const{
    std::ofstream ofs(filename.c_str());
    FT x;
    FT y;

    for(int i=0; i<lightpt.size(); i++){
        x=lightpt[i].x()*SCALING_X;
        y=lightpt[i].y()*SCALING_Y;
        ofs << Point(x,y) << std::endl;
    }

    ofs.close();
}


